import type { DatabaseTx, PaymentTransaction, Withdrawal, WithdrawalStatus } from "@taskora/database";
import type { PayoutResult } from "@taskora/payment-engine";
import { formatCurrency, parseUsd, type DestinationType } from "@taskora/shared";
import { alertTeam, notify } from "../communication/notify.js";
import { credit, debit, post, system, transact, user as account } from "../ledger/ledger.js";
import { audit, lockRow, toJson, type Actor, type Context, type Origin } from "../platform/context.js";
import { sha256Hex } from "../platform/crypto.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";

/** Échecs survenus avant tout envoi d'argent : les seuls qu'on retente seul. */
const RETRYABLE = new Set(["AUTH", "429", "NETWORK"]);

async function move(tx: DatabaseTx, withdrawal: Withdrawal, to: WithdrawalStatus, data: Partial<Withdrawal>, note: string | null, actorId: string | null): Promise<void> {
  await tx.withdrawal.update({ where: { id: withdrawal.id }, data: { ...data, status: to } });
  await tx.withdrawalEvent.create({ data: { withdrawalId: withdrawal.id, fromStatus: withdrawal.status, toStatus: to, note, actorId } });
}

/** Rend les fonds réservés : écriture inverse de la réservation (CDC 26). */
async function refund(tx: DatabaseTx, withdrawal: Withdrawal, actorId: string | null): Promise<void> {
  const reserve = await tx.ledgerTransaction.findUniqueOrThrow({ where: { idempotencyKey: `withdrawal:reserve:${withdrawal.id}` } });
  await post(tx, {
    type: "WITHDRAWAL_REFUND",
    key: `withdrawal:refund:${withdrawal.id}`,
    description: `Retrait ${withdrawal.reference} restitué`,
    userId: withdrawal.userId,
    withdrawalId: withdrawal.id,
    reversesId: reserve.id,
    actorId,
    lines: [debit(account.locked(withdrawal.userId), withdrawal.amountMicros), credit(account.available(withdrawal.userId), withdrawal.amountMicros)],
  });
}

const load = async (tx: DatabaseTx, id: string): Promise<Withdrawal> => {
  if (!(await lockRow(tx, "withdrawals", id))) throw notFound("Retrait");
  return tx.withdrawal.findUniqueOrThrow({ where: { id } });
};

export async function cancelWithdrawal(ctx: Context, userId: string, id: string, origin: Origin): Promise<void> {
  await transact(ctx, async (tx) => {
    const withdrawal = await load(tx, id);
    if (withdrawal.userId !== userId) throw notFound("Retrait");
    if (withdrawal.status !== "REQUESTED" && withdrawal.status !== "IN_REVIEW") throw conflict("WITHDRAWAL_LOCKED", "Ce retrait est déjà en cours de traitement");
    await refund(tx, withdrawal, userId);
    await move(tx, withdrawal, "CANCELLED", { closedAt: ctx.now() }, "Annulé par le titulaire", userId);
    await audit(tx, { actorId: userId, action: "withdrawal.cancel", entity: "withdrawal", entityId: id, origin });
  });
}

export async function reviewWithdrawal(ctx: Context, id: string, input: { decision: "APPROVE" | "REJECT"; reason?: string }, actor: Actor): Promise<void> {
  const { withdrawal, mode } = await transact(ctx, async (tx) => {
    const current = await load(tx, id);
    if (current.userId === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas traiter votre propre retrait", 403);
    if (current.status !== "REQUESTED" && current.status !== "IN_REVIEW") throw conflict("WITHDRAWAL_CLOSED", "Ce retrait a déjà été traité");
    const channel = await tx.payoutChannel.findUniqueOrThrow({ where: { code: current.channelCode } });
    if (input.decision === "APPROVE") {
      await move(tx, current, "APPROVED", { approvedBy: actor.id, approvedAt: ctx.now() }, input.reason ?? null, actor.id);
    } else {
      await refund(tx, current, actor.id);
      await move(tx, current, "REJECTED", { rejectionReason: input.reason, closedAt: ctx.now() }, input.reason ?? null, actor.id);
    }
    await audit(tx, { actorId: actor.id, action: `withdrawal.${input.decision.toLowerCase()}`, entity: "withdrawal", entityId: id, before: { status: current.status }, reason: input.reason, origin: actor });
    return { withdrawal: current, mode: channel.mode };
  });
  if (input.decision === "REJECT") {
    await notify(ctx, {
      userId: withdrawal.userId,
      type: "WITHDRAWAL_REJECTED",
      params: { reference: withdrawal.reference, amount: withdrawal.amountMicros.toString(), reason: input.reason ?? "" },
      link: `/app/withdrawals/${id}`,
      dedupeKey: `withdrawal-rejected:${id}`,
    });
    return;
  }
  // Au-delà du seuil, l'envoi attend une seconde personne, même s'il est automatisable.
  if (mode === "AUTOMATIC" && !(await needsSecondPerson(ctx, withdrawal.amountMicros))) {
    await ctx.queue.add("payouts", "payouts.send", { withdrawalId: id }, { jobId: `payout:${id}:1` });
  }
}

const needsSecondPerson = async (ctx: Context, amount: bigint): Promise<boolean> => amount >= parseUsd(await ctx.settings.get("withdrawals.dualApprovalAbove"));

async function assertSecondPerson(ctx: Context, withdrawal: Withdrawal, actor: Actor): Promise<void> {
  if (withdrawal.approvedBy === actor.id && (await needsSecondPerson(ctx, withdrawal.amountMicros))) {
    throw new DomainError("SECOND_PERSON", "Au-delà de ce montant, une autre personne que celle qui a approuvé doit payer", 403);
  }
}

/** Ouvre une tentative. L'index unique « un seul paiement actif » tranche en dernier ressort. */
async function openAttempt(ctx: Context, id: string, provider: string, actorId: string | null): Promise<{ withdrawal: Withdrawal; payment: PaymentTransaction } | null> {
  try {
    return await transact(ctx, async (tx) => {
      const withdrawal = await load(tx, id);
      if (withdrawal.status !== "APPROVED") return null;
      const attempt = (await tx.paymentTransaction.count({ where: { withdrawalId: id } })) + 1;
      const payment = await tx.paymentTransaction.create({
        data: {
          withdrawalId: id,
          attempt,
          provider,
          idempotencyKey: `TSK-${withdrawal.reference}-${attempt}`,
          amount: withdrawal.payoutAmount,
          currency: withdrawal.payoutCurrency,
          actorId,
        },
      });
      await move(tx, withdrawal, "PROCESSING", {}, `Tentative ${attempt} via ${provider}`, actorId);
      return { withdrawal, payment };
    });
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

/**
 * Transmet un retrait approuvé. La tentative est enregistrée et validée en base
 * avant l'appel au prestataire : en cas d'arrêt brutal, on sait qu'un envoi a
 * pu partir, et on vérifie au lieu de recommencer.
 */
export async function sendPayout(ctx: Context, id: string, actor: Actor | null = null): Promise<string> {
  const target = await ctx.db.withdrawal.findUnique({ where: { id }, include: { channel: true } });
  if (!target) throw notFound("Retrait");
  if (actor) await assertSecondPerson(ctx, target, actor);
  if (await ctx.settings.get("withdrawals.paused")) {
    if (actor) throw conflict("WITHDRAWALS_PAUSED", "Les retraits sont suspendus");
    await ctx.queue.add("payouts", "payouts.send", { withdrawalId: id }, { delayMs: 15 * 60_000 });
    return "paused";
  }
  const provider = ctx.payouts.get(target.channel.provider);
  if (!provider.automatic) {
    if (actor) throw conflict("MANUAL_CHANNEL", "Ce moyen se règle à la main : effectuez le virement puis enregistrez sa référence");
    return "manual";
  }
  if (!provider.isConfigured()) throw conflict("PROVIDER_UNCONFIGURED", `Le prestataire ${provider.name} n'est pas configuré`);
  const opened = await openAttempt(ctx, id, provider.key, actor?.id ?? null);
  if (!opened) return "skipped";
  const { withdrawal, payment } = opened;

  let result: PayoutResult;
  try {
    result = await provider.send({
      idempotencyKey: payment.idempotencyKey,
      reference: withdrawal.reference,
      amount: withdrawal.payoutAmount.toFixed(),
      currency: withdrawal.payoutCurrency,
      destinationType: target.channel.destinationType as DestinationType,
      destination: ctx.cipher.decrypt(withdrawal.destinationEnc),
      holderName: withdrawal.holderName,
    });
  } catch (error) {
    // Une exception imprévue ne prouve pas que rien n'est parti.
    result = { status: "UNKNOWN", errorMessage: error instanceof Error ? error.message : String(error) };
  }
  await settlePayment(ctx, payment.id, result, actor?.id ?? null);
  return result.status;
}

/** Applique l'issue d'un paiement, quelle que soit sa provenance. Rejouable. */
export async function settlePayment(ctx: Context, paymentId: string, result: PayoutResult, actorId: string | null = null): Promise<void> {
  const maxAttempts = await ctx.settings.get("withdrawals.maxAttempts");
  const outcome = await transact(ctx, async (tx) => {
    const reference = await tx.paymentTransaction.findUnique({ where: { id: paymentId }, select: { withdrawalId: true } });
    if (!reference) throw notFound("Paiement");
    const withdrawal = await load(tx, reference.withdrawalId);
    const payment = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: paymentId } });
    if (payment.status === "SUCCEEDED" || payment.status === "FAILED") {
      const contradiction = payment.status === "SUCCEEDED" && result.status === "FAILED";
      return { kind: contradiction ? ("contradiction" as const) : ("done" as const), withdrawal };
    }
    const status = result.status === "SENT" && payment.status === "UNKNOWN" && !result.providerRef ? "UNKNOWN" : result.status;
    await tx.paymentTransaction.update({
      where: { id: paymentId },
      data: {
        status,
        providerRef: result.providerRef ?? payment.providerRef,
        errorCode: result.errorCode ?? null,
        errorMessage: result.errorMessage?.slice(0, 500) ?? null,
        costMicros: result.costMicros ?? payment.costMicros,
        response: result.raw === undefined ? undefined : toJson(result.raw),
        checkedAt: ctx.now(),
      },
    });
    if (status === "SUCCEEDED") {
      await post(tx, {
        type: "WITHDRAWAL_PAYMENT",
        key: `withdrawal:payment:${withdrawal.id}`,
        description: `Retrait ${withdrawal.reference} payé`,
        userId: withdrawal.userId,
        withdrawalId: withdrawal.id,
        actorId,
        lines: [debit(account.locked(withdrawal.userId), withdrawal.amountMicros), credit(system("CASH"), withdrawal.netMicros), credit(system("WITHDRAWAL_FEES"), withdrawal.feeMicros)],
      });
      const cost = result.costMicros ?? payment.costMicros;
      if (cost > 0n) {
        await post(tx, {
          type: "PAYOUT_COST",
          key: `withdrawal:cost:${payment.id}`,
          description: `Frais de paiement ${withdrawal.reference}`,
          withdrawalId: withdrawal.id,
          actorId,
          lines: [debit(system("PAYOUT_COSTS"), cost), credit(system("CASH"), cost)],
        });
      }
      await move(tx, withdrawal, "PAID", { paidAt: ctx.now(), closedAt: ctx.now() }, null, actorId);
      await tx.withdrawalMethod.updateMany({ where: { id: withdrawal.methodId, verifiedAt: null }, data: { verifiedAt: ctx.now() } });
      return { kind: "paid" as const, withdrawal };
    }
    if (status === "FAILED") {
      if (RETRYABLE.has(result.errorCode ?? "") && payment.attempt < maxAttempts) {
        await move(tx, withdrawal, "APPROVED", {}, `Tentative ${payment.attempt} sans envoi : ${result.errorMessage ?? result.errorCode}`, actorId);
        return { kind: "retry" as const, withdrawal, attempt: payment.attempt };
      }
      await refund(tx, withdrawal, actorId);
      await move(tx, withdrawal, "FAILED", { closedAt: ctx.now() }, result.errorMessage ?? result.errorCode ?? null, actorId);
      return { kind: "failed" as const, withdrawal };
    }
    return { kind: status === "UNKNOWN" ? ("unknown" as const) : ("sent" as const), withdrawal };
  });

  const { withdrawal } = outcome;
  const common = { userId: withdrawal.userId, link: `/app/withdrawals/${withdrawal.id}` };
  switch (outcome.kind) {
    case "paid":
      await notify(ctx, {
        ...common,
        type: "WITHDRAWAL_PAID",
        params: { reference: withdrawal.reference, payout: formatCurrency(withdrawal.payoutAmount.toFixed(), withdrawal.payoutCurrency), amount: withdrawal.amountMicros.toString(), destination: withdrawal.destinationMask },
        dedupeKey: `withdrawal-paid:${withdrawal.id}`,
      });
      break;
    case "failed":
      await notify(ctx, { ...common, type: "WITHDRAWAL_FAILED", params: { reference: withdrawal.reference, amount: withdrawal.amountMicros.toString() }, dedupeKey: `withdrawal-failed:${withdrawal.id}` });
      break;
    case "retry":
      await ctx.queue.add("payouts", "payouts.send", { withdrawalId: withdrawal.id }, { delayMs: 5 * 60_000 * outcome.attempt, jobId: `payout:${withdrawal.id}:${outcome.attempt + 1}` });
      break;
    case "unknown":
      await alertTeam(ctx, `Paiement à vérifier : ${withdrawal.reference}`, "Le prestataire n'a pas confirmé l'issue. Aucune nouvelle tentative ne partira avant vérification.");
      break;
    case "contradiction":
      await alertTeam(ctx, `Paiement retourné : ${withdrawal.reference}`, "Le prestataire signale le retour d'un paiement déjà comptabilisé. Enregistrez un ajustement après vérification.");
      break;
    default:
  }
}

/** Constat d'un virement effectué hors plateforme, ou résolution d'une issue incertaine. */
export async function recordManualPayment(
  ctx: Context,
  id: string,
  input: { outcome: "SUCCEEDED" | "FAILED"; providerRef?: string; cost: string; note?: string; proofFileId?: string },
  actor: Actor,
): Promise<void> {
  if (input.outcome === "SUCCEEDED" && !input.providerRef) throw new DomainError("REFERENCE_REQUIRED", "Indiquez la référence du virement", 422, { field: "providerRef" });
  const withdrawal = await ctx.db.withdrawal.findUnique({ where: { id }, include: { payments: { where: { status: { in: ["CREATED", "SENT", "UNKNOWN"] } } } } });
  if (!withdrawal) throw notFound("Retrait");
  if (withdrawal.userId === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas traiter votre propre retrait", 403);
  await assertSecondPerson(ctx, withdrawal, actor);
  const payment = withdrawal.payments[0] ?? (await openAttempt(ctx, id, "manual", actor.id))?.payment;
  if (!payment) throw conflict("WITHDRAWAL_CLOSED", "Ce retrait n'attend pas de paiement");
  if (input.proofFileId) {
    const file = await ctx.db.storedFile.findFirst({ where: { id: input.proofFileId, purpose: "payment" } });
    if (!file) throw new DomainError("FILE_UNKNOWN", "Justificatif introuvable", 422);
    await ctx.db.paymentTransaction.update({ where: { id: payment.id }, data: { proofFileId: file.id } });
  }
  try {
    await settlePayment(
      ctx,
      payment.id,
      {
        status: input.outcome,
        providerRef: input.providerRef,
        costMicros: parseUsd(input.cost),
        errorCode: input.outcome === "FAILED" ? "MANUAL" : undefined,
        errorMessage: input.outcome === "FAILED" ? (input.note ?? "Paiement non effectué") : undefined,
        raw: { manual: true, note: input.note },
      },
      actor.id,
    );
  } catch (error) {
    if (isUniqueViolation(error, "providerRef")) throw conflict("REFERENCE_USED", "Cette référence de virement est déjà attachée à un autre retrait");
    throw error;
  }
  await audit(ctx.db, { actorId: actor.id, action: "withdrawal.manual_payment", entity: "withdrawal", entityId: id, after: { ...input }, reason: input.note, origin: actor });
}

/** Interroge les prestataires sur les paiements sans issue connue (CDC 10.6). */
export async function reconcilePayouts(ctx: Context): Promise<{ checked: number; settled: number; waiting: number; requeued: number }> {
  const now = ctx.now();
  // Enregistré mais jamais confirmé : le processus s'est arrêté pendant l'envoi.
  await ctx.db.paymentTransaction.updateMany({
    where: { status: "CREATED", provider: { not: "manual" }, createdAt: { lt: new Date(now.getTime() - 10 * 60_000) } },
    data: { status: "UNKNOWN", errorMessage: "Envoi interrompu avant confirmation" },
  });
  const open = await ctx.db.paymentTransaction.findMany({
    where: { status: { in: ["SENT", "UNKNOWN"] }, provider: { not: "manual" }, OR: [{ checkedAt: null }, { checkedAt: { lt: new Date(now.getTime() - 60_000) } }] },
    orderBy: { checkedAt: { sort: "asc", nulls: "first" } },
    take: 200,
  });
  const result = { checked: 0, settled: 0, waiting: 0, requeued: 0 };
  for (const payment of open) {
    result.checked += 1;
    try {
      const state = await ctx.payouts.get(payment.provider).check({ idempotencyKey: payment.idempotencyKey, providerRef: payment.providerRef, amount: payment.amount.toFixed(), currency: payment.currency });
      if (state.status === "SUCCEEDED" || state.status === "FAILED") {
        await settlePayment(ctx, payment.id, state);
        result.settled += 1;
        continue;
      }
      await ctx.db.paymentTransaction.update({ where: { id: payment.id }, data: { checkedAt: now, ...(state.status === "SENT" ? { status: "SENT" } : {}), ...(state.providerRef ? { providerRef: state.providerRef } : {}) } });
    } catch (error) {
      await ctx.db.paymentTransaction.update({ where: { id: payment.id }, data: { checkedAt: now } });
      ctx.logger.warn({ err: error, paymentId: payment.id }, "Vérification de paiement impossible");
    }
    result.waiting += 1;
    if (now.getTime() - payment.createdAt.getTime() > 48 * 3_600_000) {
      await alertTeam(ctx, `Paiement sans réponse : ${payment.idempotencyKey}`, "Plus de 48 heures sans issue. Vérifiez chez le prestataire puis enregistrez le résultat à la main.");
    }
  }
  // Retraits automatiques approuvés dont la tâche d'envoi a disparu de la file.
  const forgotten = await ctx.db.withdrawal.findMany({
    where: { status: "APPROVED", channel: { mode: "AUTOMATIC" }, approvedAt: { lt: new Date(now.getTime() - 60 * 60_000) }, updatedAt: { lt: new Date(now.getTime() - 60 * 60_000) } },
    select: { id: true, amountMicros: true, approvedBy: true },
    take: 100,
  });
  for (const item of forgotten) {
    if (item.approvedBy && (await needsSecondPerson(ctx, item.amountMicros))) continue;
    await ctx.queue.add("payouts", "payouts.send", { withdrawalId: item.id });
    result.requeued += 1;
  }
  return result;
}

export async function receivePaymentWebhook(ctx: Context, providerKey: string, input: { headers: Record<string, string>; rawBody: string; ip?: string }): Promise<"accepted" | "duplicate" | "invalid"> {
  let provider;
  try {
    provider = ctx.payouts.get(providerKey);
  } catch {
    throw notFound("Prestataire");
  }
  if (!provider.readWebhook) throw notFound("Prestataire");
  let reading: Awaited<ReturnType<NonNullable<typeof provider.readWebhook>>>;
  try {
    reading = await provider.readWebhook(input);
  } catch (error) {
    ctx.logger.warn({ err: error, provider: providerKey }, "Notification de paiement illisible");
    reading = { valid: false, notice: null };
  }
  const { valid, notice } = reading;
  const dedupeKey = valid && notice ? `payment:${providerKey}:${notice.eventId}` : `payment-${valid ? "other" : "rejected"}:${providerKey}:${sha256Hex(input.rawBody)}`;
  const event = { source: "PAYMENT", method: "POST", url: `/${providerKey}`, headers: {}, body: input.rawBody.slice(0, 20_000), ip: input.ip, signatureValid: valid, dedupeKey };
  try {
    await ctx.db.webhookEvent.create({ data: { ...event, status: !valid ? "REJECTED" : notice ? "PROCESSING" : "IGNORED" } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const previous = await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { duplicates: { increment: 1 } } });
    if (previous.status !== "FAILED" && previous.status !== "PROCESSING") return valid ? "duplicate" : "invalid";
  }
  if (!valid) return "invalid";
  if (!notice) return "accepted";
  const payment = await ctx.db.paymentTransaction.findFirst({
    where: { provider: providerKey, OR: [...(notice.idempotencyKey ? [{ idempotencyKey: notice.idempotencyKey }] : []), ...(notice.providerRef ? [{ providerRef: notice.providerRef }] : [])] },
  });
  try {
    if (payment) await settlePayment(ctx, payment.id, notice);
    await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { status: payment ? "PROCESSED" : "IGNORED", processedAt: ctx.now(), lastError: payment ? null : "Paiement inconnu" } });
  } catch (error) {
    await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { status: "FAILED", lastError: error instanceof Error ? error.message : String(error) } });
    throw error;
  }
  return "accepted";
}

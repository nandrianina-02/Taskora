import type { Conversion, DatabaseTx, OfferClick, Partner } from "@taskora/database";
import { PostbackFormatError, type AdapterContext, type NormalizedEvent, type PartnerAdapter, type PostbackRequest } from "@taskora/partner-engine";
import { notify } from "../communication/notify.js";
import { conversionSignals, NEEDS_REVIEW, recordFraud } from "../fraud/signals.js";
import { transact } from "../ledger/ledger.js";
import { ipAllowed as callerAllowed } from "../partners/addresses.js";
import { adapterContext } from "../partners/credentials.js";
import { audit, lockRow, toJson, type Context } from "../platform/context.js";
import { reference, sha256Hex } from "../platform/crypto.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";
import { createReward, releaseReward, reverseReward } from "../rewards/rewards.js";

const MAX_ATTEMPTS = 8;

/** En-têtes utiles au diagnostic. Les autres peuvent contenir des secrets. */
const KEPT_HEADERS = ["content-type", "user-agent", "x-forwarded-for", "cf-connecting-ip", "x-lootably-webhook-id", "x-lootably-webhook-type"];

export interface IncomingWebhook {
  slug: string;
  method: string;
  /** Partie « ?… » exactement telle que reçue. */
  rawQuery: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  rawBody: string;
  ip?: string;
}

/**
 * Réception d'une notification (CDC 7.5). On vérifie, on enregistre et on
 * répond ; le traitement vient après, hors de la requête. Aucun portefeuille
 * n'est touché ici.
 */
export async function receiveWebhook(ctx: Context, incoming: IncomingWebhook) {
  const partner = await ctx.db.partner.findUnique({ where: { slug: incoming.slug } });
  if (!partner || partner.internal || partner.status === "DRAFT" || partner.status === "DISABLED") throw notFound("Partenaire");
  const { adapter, context } = await adapterContext(ctx, partner);
  const request: PostbackRequest = { ...incoming, rawUrl: `${context.webhookUrl}${incoming.rawQuery}` };

  const ipAllowed = callerAllowed(partner.allowedIps, incoming.ip);
  let verification: { valid: boolean; reason?: string };
  try {
    verification = ipAllowed ? adapter.verify(context, request) : { valid: false, reason: "Adresse IP non autorisée" };
  } catch (error) {
    verification = { valid: false, reason: error instanceof Error ? error.message : "Vérification impossible" };
  }

  let event: NormalizedEvent | null = null;
  let parseError: string | null = null;
  if (verification.valid) {
    try {
      event = adapter.parse(context, request);
    } catch (error) {
      if (!(error instanceof PostbackFormatError)) throw error;
      parseError = error.message;
    }
  }

  // Une notification refusée est conservée, mais sous une clé distincte : sinon
  // un faux message bloquerait le vrai en occupant son identifiant.
  const dedupeKey = event
    ? `partner:${partner.id}:${event.eventId}`
    : `rejected:${partner.id}:${sha256Hex(`${incoming.method}${incoming.rawQuery}${incoming.rawBody}`)}`;
  const status = !verification.valid ? "REJECTED" : parseError ? "FAILED" : "RECEIVED";
  try {
    const stored = await ctx.db.webhookEvent.create({
      data: {
        source: "PARTNER",
        partnerId: partner.id,
        method: incoming.method,
        url: incoming.rawQuery,
        headers: Object.fromEntries(KEPT_HEADERS.filter((name) => incoming.headers[name]).map((name) => [name, incoming.headers[name]])),
        body: incoming.rawBody ? incoming.rawBody.slice(0, 20_000) : null,
        ip: incoming.ip,
        signatureValid: verification.valid,
        dedupeKey,
        status,
        lastError: verification.reason ?? parseError,
      },
    });
    if (status === "REJECTED") {
      await ctx.db.securityEvent.create({
        data: { type: "WEBHOOK_REJECTED", severity: "WARNING", ip: incoming.ip, details: { partner: partner.slug, reason: verification.reason ?? "" } },
      });
      return adapter.acknowledge("invalid", context);
    }
    if (status === "FAILED") return adapter.acknowledge("error", context);
    await ctx.queue.add("conversions", "conversions.webhook", { eventId: stored.id }, { jobId: `webhook:${stored.id}` });
    return adapter.acknowledge("accepted", context);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { duplicates: { increment: 1 } } });
    return adapter.acknowledge(verification.valid ? (parseError ? "error" : "duplicate") : "invalid", context);
  }
}

/** Traite une notification enregistrée. Rejouable autant de fois que nécessaire. */
export async function processWebhook(ctx: Context, eventId: string): Promise<string> {
  const stored = await ctx.db.webhookEvent.findUnique({ where: { id: eventId }, include: { partner: true } });
  if (!stored?.partner || !stored.signatureValid) return "ignored";
  if (stored.status === "PROCESSED" || stored.status === "IGNORED") return "done";
  // Prise en charge exclusive : deux workers ne traitent pas le même évènement.
  const claimed = await ctx.db.webhookEvent.updateMany({
    where: {
      id: eventId,
      OR: [{ status: { in: ["RECEIVED", "FAILED"] } }, { status: "PROCESSING", nextAttemptAt: { lt: ctx.now() } }],
    },
    data: { status: "PROCESSING", attempts: { increment: 1 }, nextAttemptAt: new Date(ctx.now().getTime() + 5 * 60_000) },
  });
  if (claimed.count === 0) return "busy";

  const started = Date.now();
  const attempt = stored.attempts + 1;
  try {
    const { adapter, context } = await adapterContext(ctx, stored.partner);
    const event = adapter.parse(context, {
      method: stored.method,
      rawUrl: `${context.webhookUrl}${stored.url}`,
      query: Object.fromEntries(new URLSearchParams(stored.url)),
      headers: stored.headers as Record<string, string>,
      rawBody: stored.body ?? "",
      ip: stored.ip ?? undefined,
    });
    const outcome = await applyEvent(ctx, stored.partner, event, stored.id);
    await ctx.db.$transaction([
      ctx.db.webhookEvent.update({
        where: { id: eventId },
        data: {
          status: outcome.ignored ? "IGNORED" : "PROCESSED",
          processedAt: ctx.now(),
          nextAttemptAt: null,
          conversionId: outcome.conversionId,
          lastError: outcome.ignored ?? null,
        },
      }),
      ctx.db.webhookAttempt.create({ data: { eventId, attempt, ok: true, durationMs: Date.now() - started } }),
    ]);
    return outcome.ignored ? "ignored" : "processed";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const exhausted = attempt >= MAX_ATTEMPTS;
    await ctx.db.$transaction([
      ctx.db.webhookEvent.update({
        where: { id: eventId },
        data: {
          status: "FAILED",
          lastError: message.slice(0, 1000),
          nextAttemptAt: exhausted ? null : new Date(ctx.now().getTime() + Math.min(2 ** attempt, 360) * 60_000),
        },
      }),
      ctx.db.webhookAttempt.create({ data: { eventId, attempt, ok: false, error: message.slice(0, 1000), durationMs: Date.now() - started } }),
    ]);
    ctx.logger.error({ err: error, eventId, attempt }, "Notification partenaire en échec");
    return "failed";
  }
}

/** Reprend les évènements oubliés par la file : redémarrage, Redis vidé, échec passager. */
export async function sweepWebhooks(ctx: Context): Promise<{ requeued: number }> {
  const now = ctx.now();
  const late = await ctx.db.webhookEvent.findMany({
    where: {
      source: "PARTNER",
      signatureValid: true,
      OR: [
        { status: "RECEIVED", receivedAt: { lt: new Date(now.getTime() - 2 * 60_000) } },
        { status: { in: ["FAILED", "PROCESSING"] }, nextAttemptAt: { lt: now } },
      ],
    },
    orderBy: { receivedAt: "asc" },
    take: 200,
    select: { id: true, attempts: true },
  });
  for (const event of late) {
    await ctx.queue.add("conversions", "conversions.webhook", { eventId: event.id }, { jobId: `webhook:${event.id}:${event.attempts}` });
  }
  return { requeued: late.length };
}

export async function replayWebhook(ctx: Context, eventId: string): Promise<void> {
  const event = await ctx.db.webhookEvent.findUnique({ where: { id: eventId } });
  if (!event) throw notFound("Évènement");
  if (!event.signatureValid) throw conflict("WEBHOOK_UNSIGNED", "Une notification non authentifiée ne peut pas être rejouée");
  if (event.status === "PROCESSED") throw conflict("WEBHOOK_DONE", "Cette notification est déjà traitée");
  await ctx.db.webhookEvent.update({ where: { id: eventId }, data: { status: "FAILED", attempts: 0, nextAttemptAt: ctx.now() } });
  await ctx.queue.add("conversions", "conversions.webhook", { eventId }, { jobId: `webhook:${eventId}:replay:${Date.now()}` });
}

interface Outcome {
  conversionId?: string;
  ignored?: string;
}

export async function applyEvent(ctx: Context, partner: Partner, event: NormalizedEvent, webhookEventId: string | null): Promise<Outcome> {
  switch (event.outcome) {
    case "REVERSED":
      return applyReversal(ctx, partner, event, webhookEventId);
    case "ADJUSTED":
      if (event.grossMicros < 0n) return applyReversal(ctx, partner, event, webhookEventId, -event.grossMicros);
      if (event.grossMicros === 0n) return { ignored: "Ajustement sans effet financier" };
      return applyConversion(ctx, partner, { ...event, kind: "BONUS", outcome: "APPROVED" }, webhookEventId);
    default:
      return applyConversion(ctx, partner, event, webhookEventId);
  }
}

async function attribute(ctx: Context, tx: DatabaseTx, partner: Partner, event: NormalizedEvent) {
  const flags: string[] = [];
  const isUuid = event.clickId && /^[0-9a-f-]{36}$/i.test(event.clickId);
  let click: OfferClick | null = isUuid ? await tx.offerClick.findFirst({ where: { id: event.clickId, partnerId: partner.id } }) : null;
  const owner = event.userRef ? await tx.partnerUser.findFirst({ where: { ref: event.userRef, partnerId: partner.id } }) : null;
  const userId = owner?.userId ?? click?.userId;
  if (!userId) return null;
  if (click && owner && click.userId !== owner.userId) {
    flags.push("CLICK_MISMATCH");
    click = null;
  }
  const validity = await ctx.settings.get("offers.clickValidityDays");
  const since = new Date(ctx.now().getTime() - validity * 86_400_000);
  if (!click) {
    // Le partenaire n'a pas renvoyé la référence : on rattache au dernier
    // démarrage de cette offre, à défaut au dernier passage chez lui.
    const offer = event.offerExternalId ? await tx.offer.findUnique({ where: { partnerId_externalId: { partnerId: partner.id, externalId: event.offerExternalId } }, select: { id: true } }) : null;
    click =
      (offer ? await tx.offerClick.findFirst({ where: { userId, offerId: offer.id, createdAt: { gte: since } }, orderBy: { createdAt: "desc" } }) : null) ??
      (await tx.offerClick.findFirst({ where: { userId, partnerId: partner.id, createdAt: { gte: since } }, orderBy: { createdAt: "desc" } }));
    flags.push(click ? "CLICK_INFERRED" : "NO_CLICK");
  } else if (click.createdAt < since) {
    flags.push("EXPIRED_CLICK");
  }
  return { userId, click, flags };
}

async function applyConversion(ctx: Context, partner: Partner, event: NormalizedEvent, webhookEventId: string | null): Promise<Outcome> {
  let result: { conversion: Conversion; created: boolean; review: boolean; rewardUser: bigint } | { ignored: string };
  try {
    result = await transact(ctx, async (tx) => {
      const existing = await tx.conversion.findUnique({ where: { partnerId_externalId: { partnerId: partner.id, externalId: event.externalId } }, include: { reward: true } });
      if (existing) return advance(ctx, tx, partner, existing, event, webhookEventId);

      const match = await attribute(ctx, tx, partner, event);
      if (!match) return { ignored: "Utilisateur inconnu : la notification ne correspond à aucun membre" };
      const { userId, click, flags } = match;
      const account = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const offer =
        (event.offerExternalId ? await tx.offer.findUnique({ where: { partnerId_externalId: { partnerId: partner.id, externalId: event.offerExternalId } } }) : null) ??
        (click?.offerId ? await tx.offer.findUnique({ where: { id: click.offerId } }) : null);

      const refused = event.outcome === "REJECTED" || (event.kind === "SCREENOUT" && event.grossMicros <= 0n);
      if (!refused) flags.push(...(await conversionSignals(ctx, tx, { account, click, offer, event })));
      if (event.outcome === "PENDING") flags.push("AWAITING_PARTNER");
      const review = flags.some((flag) => NEEDS_REVIEW.has(flag));

      const conversion = await tx.conversion.create({
        data: {
          reference: reference("CNV"),
          partnerId: partner.id,
          externalId: event.externalId,
          offerId: offer?.id,
          offerTitle: event.offerName ?? offer?.title ?? partner.name,
          clickId: click?.id,
          userId,
          type: event.kind,
          goalId: event.goalId,
          goalName: event.goalName,
          grossMicros: refused ? 0n : event.grossMicros,
          country: event.country ?? click?.country ?? account.country,
          status: refused ? "REJECTED" : "PENDING",
          flags,
          occurredAt: event.occurredAt ?? ctx.now(),
        },
      });
      await tx.conversionEvent.create({
        data: { conversionId: conversion.id, kind: "RECEIVED", toStatus: conversion.status, webhookEventId, details: toJson({ flags, outcome: event.outcome }) },
      });
      const reward = refused ? null : await createReward(ctx, tx, conversion, partner, { categoryCode: offer?.categoryCode ?? null, country: account.country, review });

      if (click) await tx.offerClick.updateMany({ where: { id: click.id, convertedAt: null }, data: { convertedAt: ctx.now() } });
      if (offer) {
        if (!refused) await tx.offer.update({ where: { id: offer.id }, data: { completions: { increment: 1 } } });
        await updateProgress(tx, userId, offer.id, event, refused);
      }
      for (const flag of flags.filter((item) => NEEDS_REVIEW.has(item))) {
        await recordFraud(tx, { userId, type: flag, conversionId: conversion.id, dedupeKey: `${flag}:${conversion.id}`, details: { partner: partner.slug, reference: conversion.reference } });
      }
      return { conversion, created: true, review, rewardUser: (reward?.userMicros ?? 0n) + (reward?.bonusMicros ?? 0n) };
    });
  } catch (error) {
    // Deux notifications simultanées : la seconde reprend le chemin « existante ».
    if (isUniqueViolation(error, "externalId", "partnerId")) return applyConversion(ctx, partner, event, webhookEventId);
    throw error;
  }
  if ("ignored" in result) return result;

  const { conversion, created, rewardUser, review } = result;
  if (created) {
    if (conversion.status === "REJECTED") {
      await notify(ctx, { userId: conversion.userId, type: "OFFER_REJECTED", params: { title: conversion.offerTitle }, link: "/app/history", dedupeKey: `rejected:${conversion.id}` });
    } else if (rewardUser > 0n && (partner.holdDays > 0 || review)) {
      // Sans délai de validation, l'annonce « disponible » suit aussitôt.
      await notify(ctx, { userId: conversion.userId, type: "REWARD_PENDING", params: { title: conversion.offerTitle, amount: rewardUser.toString() }, link: "/app/history", dedupeKey: `pending:${conversion.id}` });
    }
    await ctx.queue.add("fraud", "fraud.assess", { userId: conversion.userId, trigger: "conversion" }, { jobId: `assess:${conversion.userId}:${Math.floor(Date.now() / 60_000)}` });
  }
  return { conversionId: conversion.id };
}

/** Une même transaction peut passer de « en attente » à « validée » ou « refusée ». */
async function advance(
  ctx: Context,
  tx: DatabaseTx,
  partner: Partner,
  existing: Conversion & { reward: { id: string } | null },
  event: NormalizedEvent,
  webhookEventId: string | null,
): Promise<{ conversion: Conversion; created: false; review: boolean; rewardUser: bigint }> {
  await lockRow(tx, "conversions", existing.id);
  const current = await tx.conversion.findUniqueOrThrow({ where: { id: existing.id } });
  const unchanged = { conversion: current, created: false as const, review: false, rewardUser: 0n };
  if (current.status !== "PENDING" || !current.flags.includes("AWAITING_PARTNER")) return unchanged;

  if (event.outcome === "APPROVED") {
    const conversion = await tx.conversion.update({ where: { id: current.id }, data: { flags: current.flags.filter((flag) => flag !== "AWAITING_PARTNER") } });
    if (existing.reward) {
      await tx.reward.update({ where: { id: existing.reward.id }, data: { availableAt: new Date(ctx.now().getTime() + partner.holdDays * 86_400_000) } });
    }
    await tx.conversionEvent.create({ data: { conversionId: current.id, kind: "PARTNER_APPROVED", fromStatus: "PENDING", toStatus: "PENDING", webhookEventId } });
    return { ...unchanged, conversion };
  }
  if (event.outcome === "REJECTED") {
    if (existing.reward) await reverseReward(ctx, tx, existing.reward.id, { reason: "Refusée par le partenaire", source: "PARTNER", key: `reject:${event.eventId}`, refused: true });
    const conversion = await tx.conversion.update({ where: { id: current.id }, data: { status: "REJECTED" } });
    await tx.conversionEvent.create({ data: { conversionId: current.id, kind: "PARTNER_REJECTED", fromStatus: "PENDING", toStatus: "REJECTED", webhookEventId } });
    if (current.offerId) await tx.userOffer.updateMany({ where: { userId: current.userId, offerId: current.offerId }, data: { status: "REJECTED" } });
    return { ...unchanged, conversion };
  }
  return unchanged;
}

async function updateProgress(tx: DatabaseTx, userId: string, offerId: string, event: NormalizedEvent, refused: boolean): Promise<void> {
  const current = await tx.userOffer.findUnique({ where: { userId_offerId: { userId, offerId } } });
  // On n'affiche que les étapes réellement transmises par le partenaire (CDC 6.1 B).
  const progress = (current?.progress ?? {}) as { goals?: string[] };
  const goals = event.goalId ? [...new Set([...(progress.goals ?? []), event.goalId])] : progress.goals;
  const status = refused ? ("REJECTED" as const) : ("PENDING" as const);
  await tx.userOffer.upsert({
    where: { userId_offerId: { userId, offerId } },
    create: { userId, offerId, status, progress: goals ? { goals } : {} },
    update: { status, progress: goals ? { goals } : {} },
  });
}

async function applyReversal(ctx: Context, partner: Partner, event: NormalizedEvent, webhookEventId: string | null, grossMicros?: bigint): Promise<Outcome> {
  const target = event.originalExternalId ?? event.externalId;
  const result = await transact(ctx, async (tx) => {
    const conversion = await tx.conversion.findUnique({ where: { partnerId_externalId: { partnerId: partner.id, externalId: target } }, include: { reward: true } });
    // L'annulation peut précéder la conversion : l'échec provoque une reprise.
    if (!conversion) throw new DomainError("CONVERSION_MISSING", `Conversion « ${target} » pas encore reçue`, 409);
    await lockRow(tx, "conversions", conversion.id);
    if (conversion.status === "REVERSED" || conversion.status === "REJECTED") return { conversion, reversed: null };
    const reversed = conversion.reward
      ? await reverseReward(ctx, tx, conversion.reward.id, { grossMicros, reason: "Annulée par le partenaire", source: "PARTNER", key: event.eventId })
      : { amount: 0n, full: true };
    if (reversed?.full) {
      await tx.conversion.update({ where: { id: conversion.id }, data: { status: "REVERSED", reversedAt: ctx.now() } });
      if (conversion.offerId) await tx.userOffer.updateMany({ where: { userId: conversion.userId, offerId: conversion.offerId }, data: { status: "CANCELLED" } });
    }
    await tx.conversionEvent.create({
      data: {
        conversionId: conversion.id,
        kind: reversed?.full ? "REVERSED" : "PARTIALLY_REVERSED",
        fromStatus: conversion.status,
        toStatus: reversed?.full ? "REVERSED" : conversion.status,
        webhookEventId,
        details: toJson({ amount: reversed?.amount ?? 0n }),
      },
    });
    return { conversion, reversed };
  });
  if (result.reversed && result.reversed.amount > 0n) {
    await notify(ctx, {
      userId: result.conversion.userId,
      type: "REWARD_REVERSED",
      params: { title: result.conversion.offerTitle, amount: result.reversed.amount.toString() },
      link: "/app/history",
      dedupeKey: `reversed:${result.conversion.id}:${event.eventId}`,
    });
    await ctx.queue.add("fraud", "fraud.assess", { userId: result.conversion.userId, trigger: "reversal" });
  }
  return { conversionId: result.conversion.id };
}

/** Décision humaine sur une conversion, toujours motivée et journalisée. */
export async function decideConversion(ctx: Context, conversionId: string, decision: "APPROVE" | "REJECT" | "REVERSE" | "HOLD", reason: string, actorId: string): Promise<void> {
  const conversion = await ctx.db.conversion.findUnique({ where: { id: conversionId }, include: { reward: { include: { partner: { select: { holdDays: true } } } } } });
  if (!conversion) throw notFound("Conversion");
  const reward = conversion.reward;
  // L'audit suit la décision effective : une tentative refusée par un contrôle
  // ne doit pas laisser croire qu'elle a eu lieu.
  const record = () => audit(ctx.db, { actorId, action: `conversion.${decision.toLowerCase()}`, entity: "conversion", entityId: conversionId, before: { status: conversion.status, reward: reward?.status ?? null }, reason });
  if (decision === "APPROVE") {
    if (conversion.status !== "PENDING" || !reward) throw conflict("CONVERSION_CLOSED", "Cette conversion n'attend plus de décision");
    if (conversion.flags.includes("AWAITING_PARTNER")) throw conflict("AWAITING_PARTNER", "Le partenaire n'a pas encore confirmé cette conversion");
    await ctx.db.fraudEvent.updateMany({ where: { conversionId, status: { in: ["OPEN", "REVIEWING"] } }, data: { status: "DISMISSED", handledBy: actorId, handledAt: ctx.now(), resolution: reason } });
    // L'examen lève le doute, pas le délai du partenaire : tant que celui-ci
    // court, le revenu n'est pas acquis (CDC 32). Le délai d'examen ajouté à
    // la création, lui, n'a plus d'objet.
    const partnerDue = new Date(reward.createdAt.getTime() + reward.partner.holdDays * 86_400_000);
    if (partnerDue > ctx.now()) {
      await ctx.db.reward.updateMany({ where: { id: reward.id, status: { in: ["PENDING", "UNDER_REVIEW"] } }, data: { status: "PENDING", availableAt: partnerDue } });
      await ctx.db.conversionEvent.create({ data: { conversionId, kind: "REVIEWED", actorId, details: { reason, availableAt: partnerDue.toISOString() } } });
      await record();
      return;
    }
    await releaseReward(ctx, reward.id, actorId);
    await record();
    return;
  }
  if (decision === "HOLD") {
    const held = await ctx.db.reward.updateMany({ where: { conversionId, status: "PENDING" }, data: { status: "UNDER_REVIEW" } });
    if (held.count === 0) throw conflict("CONVERSION_CLOSED", "Cette conversion n'attend plus de décision");
    await ctx.db.conversionEvent.create({ data: { conversionId, kind: "HELD", actorId, details: { reason } } });
    await record();
    return;
  }
  const amount = await transact(ctx, async (tx) => {
    await lockRow(tx, "conversions", conversionId);
    const fresh = await tx.conversion.findUniqueOrThrow({ where: { id: conversionId } });
    const expected = decision === "REJECT" ? "PENDING" : "APPROVED";
    if (fresh.status !== expected) throw conflict("CONVERSION_CLOSED", "L'état de cette conversion a changé");
    const reversed = reward ? await reverseReward(ctx, tx, reward.id, { reason, source: "ADMIN", key: `admin:${decision}`, actorId, refused: decision === "REJECT" }) : null;
    const status = decision === "REJECT" ? ("REJECTED" as const) : ("REVERSED" as const);
    await tx.conversion.update({ where: { id: conversionId }, data: { status, reversedAt: decision === "REVERSE" ? ctx.now() : undefined } });
    await tx.conversionEvent.create({ data: { conversionId, kind: decision === "REJECT" ? "REJECTED" : "REVERSED", fromStatus: fresh.status, toStatus: status, actorId, details: { reason } } });
    if (fresh.offerId) await tx.userOffer.updateMany({ where: { userId: fresh.userId, offerId: fresh.offerId }, data: { status: "REJECTED" } });
    return reversed?.amount ?? 0n;
  });
  await record();
  await notify(ctx, {
    userId: conversion.userId,
    type: decision === "REJECT" ? "OFFER_REJECTED" : "REWARD_REVERSED",
    params: { title: conversion.offerTitle, amount: amount.toString(), reason },
    link: "/app/history",
    dedupeKey: `admin-${decision}:${conversionId}`,
  });
}

export type { AdapterContext, PartnerAdapter };

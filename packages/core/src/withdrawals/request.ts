import type { PayoutChannel, User, WithdrawalMethod } from "@taskora/database";
import { applyBps, convertFromUsd, maskDestination, normalizeDestination, parseUsd, rateWithMargin, VERIFICATION_LEVELS } from "@taskora/shared";
import type { withdrawalMethodSchema, withdrawalRequestSchema, z } from "@taskora/validation";
import { reauthenticate } from "../auth/auth.js";
import { notify } from "../communication/notify.js";
import { assessUser, isBlocked } from "../fraud/risk.js";
import { recordFraud } from "../fraud/signals.js";
import { balances, credit, debit, post, transact, user as account } from "../ledger/ledger.js";
import { audit, lockRow, type Context, type Origin } from "../platform/context.js";
import { reference } from "../platform/crypto.js";
import { conflict, DomainError, notFound } from "../platform/errors.js";
import { enforceLimit } from "../platform/store.js";
import { verificationLevel } from "../users/profile.js";
import { currentRate } from "./rates.js";

const OPEN = ["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING", "PAID"] as const;

async function channelAvailable(ctx: Context, channel: PayoutChannel, country: string): Promise<boolean> {
  if (!channel.enabled || !channel.operationalConfirmedAt) return false;
  if (!channel.countries.includes(country) && !channel.countries.includes("*")) return false;
  if (["TRON", "EVM", "BITCOIN"].includes(channel.destinationType) && !(await ctx.settings.flag("crypto_payouts"))) return false;
  return true;
}

/** Moyens proposés dans un pays. Public : sert aussi à la page « Moyens de paiement ». */
export async function channelsFor(ctx: Context, country: string) {
  const channels = await ctx.db.payoutChannel.findMany({ where: { enabled: true }, orderBy: { sortOrder: "asc" } });
  const result = [];
  for (const channel of channels) {
    if (!(await channelAvailable(ctx, channel, country))) continue;
    const { provider: _provider, operationalConfirmedBy: _by, enabled: _enabled, ...view } = channel;
    result.push(view);
  }
  return result;
}

export async function addMethod(ctx: Context, user: User, input: z.output<typeof withdrawalMethodSchema>, origin: Origin) {
  await enforceLimit(ctx.store, "method-add", user.id, 6, 86_400);
  // Une nouvelle destination est la porte de sortie d'une session détournée :
  // preuve d'identité, puis délai de sécurité et avis au titulaire (CDC 4.5, 10.2).
  await reauthenticate(ctx, user, { password: input.password, code: input.code });
  const channel = await ctx.db.payoutChannel.findUnique({ where: { code: input.channelCode } });
  if (!channel || !(await channelAvailable(ctx, channel, user.country))) throw conflict("CHANNEL_UNAVAILABLE", "Ce moyen de retrait n'est pas proposé dans votre pays");
  const destination = normalizeDestination(channel.destinationType, input.destination);
  if (!destination) throw new DomainError("INVALID_DESTINATION", "Ces coordonnées ne correspondent pas à ce moyen de retrait", 422, { field: "destination" });
  const destinationHash = ctx.cipher.fingerprint("destination", destination);
  if (await isBlocked(ctx, [{ type: "DESTINATION", value: destinationHash }])) throw new DomainError("DESTINATION_REFUSED", "Ces coordonnées ne peuvent pas être utilisées", 403);

  const existing = await ctx.db.withdrawalMethod.findFirst({ where: { userId: user.id, destinationHash, channelCode: channel.code, archivedAt: null } });
  if (existing) throw conflict("METHOD_EXISTS", "Ce moyen de retrait est déjà enregistré");
  const elsewhere = await ctx.db.withdrawalMethod.findMany({ where: { destinationHash, userId: { not: user.id }, user: { status: { not: "DELETED" } } }, distinct: ["userId"], select: { userId: true } });
  const cooldown = await ctx.settings.get("withdrawals.methodCooldownHours");

  const method = await ctx.db.$transaction(async (tx) => {
    const first = (await tx.withdrawalMethod.count({ where: { userId: user.id, archivedAt: null } })) === 0;
    const isPrimary = first || input.isPrimary;
    if (isPrimary) await tx.withdrawalMethod.updateMany({ where: { userId: user.id, isPrimary: true }, data: { isPrimary: false } });
    const created = await tx.withdrawalMethod.create({
      data: {
        userId: user.id,
        channelCode: channel.code,
        label: input.label || null,
        holderName: input.holderName,
        destinationEnc: ctx.cipher.encrypt(destination),
        destinationMask: maskDestination(channel.destinationType, destination),
        destinationHash,
        isPrimary,
        usableFrom: new Date(ctx.now().getTime() + cooldown * 3_600_000),
      },
    });
    for (const other of elsewhere) {
      await recordFraud(tx, { userId: user.id, type: "SHARED_DESTINATION", dedupeKey: `shared-destination:${user.id}:${other.userId}`, details: { other: other.userId, channel: channel.code } });
    }
    await audit(tx, { actorId: user.id, action: "method.add", entity: "withdrawal_method", entityId: created.id, after: { channel: channel.code, mask: created.destinationMask }, origin });
    return created;
  });
  await notify(ctx, { userId: user.id, type: "SECURITY_METHOD_ADDED", params: { destination: method.destinationMask, hours: cooldown }, link: "/app/withdrawals/methods", dedupeKey: `method:${method.id}` });
  if (elsewhere.length) await ctx.queue.add("fraud", "fraud.assess", { userId: user.id, trigger: "shared-destination" });
  return methodView(method, channel);
}

export function methodView(method: WithdrawalMethod, channel: PayoutChannel) {
  return {
    id: method.id,
    channelCode: method.channelCode,
    nameFr: channel.nameFr,
    nameEn: channel.nameEn,
    label: method.label,
    holderName: method.holderName,
    destination: method.destinationMask,
    isPrimary: method.isPrimary,
    verified: Boolean(method.verifiedAt),
    usableFrom: method.usableFrom,
    createdAt: method.createdAt,
    // Conditions du canal, montrées avant la saisie du montant : minimum,
    // frais et délai ne doivent pas se découvrir au dernier écran.
    minMicros: channel.minMicros,
    maxMicros: channel.maxMicros,
    feeFixedMicros: channel.feeFixedMicros,
    feeBps: channel.feeBps,
    etaHours: channel.etaHours,
  };
}

export async function listMethods(ctx: Context, userId: string) {
  const rows = await ctx.db.withdrawalMethod.findMany({ where: { userId, archivedAt: null }, include: { channel: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] });
  return rows.map((row) => methodView(row, row.channel));
}

/** On ne modifie que l'étiquette : changer de destination, c'est ajouter un moyen, avec son délai. */
export async function updateMethod(ctx: Context, userId: string, id: string, input: { label?: string; isPrimary?: boolean }): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const method = await tx.withdrawalMethod.findFirst({ where: { id, userId, archivedAt: null } });
    if (!method) throw notFound("Moyen de retrait");
    if (input.isPrimary) await tx.withdrawalMethod.updateMany({ where: { userId, isPrimary: true }, data: { isPrimary: false } });
    await tx.withdrawalMethod.update({ where: { id }, data: { label: input.label === undefined ? undefined : input.label || null, isPrimary: input.isPrimary || method.isPrimary } });
  });
}

export async function removeMethod(ctx: Context, userId: string, id: string, origin: Origin): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const method = await tx.withdrawalMethod.findFirst({ where: { id, userId, archivedAt: null } });
    if (!method) throw notFound("Moyen de retrait");
    const busy = await tx.withdrawal.count({ where: { methodId: id, status: { in: ["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING"] } } });
    if (busy > 0) throw conflict("METHOD_BUSY", "Un retrait en cours utilise ce moyen");
    // Archivé plutôt qu'effacé : les anciens retraits doivent rester lisibles.
    await tx.withdrawalMethod.update({ where: { id }, data: { archivedAt: ctx.now(), isPrimary: false } });
    const next = method.isPrimary ? await tx.withdrawalMethod.findFirst({ where: { userId, archivedAt: null }, orderBy: { createdAt: "asc" } }) : null;
    if (next) await tx.withdrawalMethod.update({ where: { id: next.id }, data: { isPrimary: true } });
    await audit(tx, { actorId: userId, action: "method.remove", entity: "withdrawal_method", entityId: id, before: { mask: method.destinationMask }, origin });
  });
}

export interface Blocker {
  code: string;
  details?: Record<string, unknown>;
}

/** Conditions du compte, indépendantes du montant. L'interface les affiche d'avance. */
export async function accountBlockers(ctx: Context, user: User): Promise<Blocker[]> {
  const blockers: Blocker[] = [];
  const now = ctx.now();
  if (await ctx.settings.get("withdrawals.paused")) blockers.push({ code: "WITHDRAWALS_PAUSED" });
  if (!user.emailVerifiedAt) blockers.push({ code: "EMAIL_UNVERIFIED" });
  if (user.status !== "ACTIVE") blockers.push({ code: user.status === "LIMITED" ? "ACCOUNT_UNDER_REVIEW" : "ACCOUNT_RESTRICTED" });
  const minAge = await ctx.settings.get("withdrawals.minAccountAgeDays");
  const oldEnough = new Date(user.createdAt.getTime() + minAge * 86_400_000);
  if (oldEnough > now) blockers.push({ code: "ACCOUNT_TOO_RECENT", details: { until: oldEnough.toISOString() } });
  if (user.withdrawalsLockedUntil && user.withdrawalsLockedUntil > now) blockers.push({ code: "SECURITY_LOCK", details: { until: user.withdrawalsLockedUntil.toISOString() } });
  const wallet = await ctx.db.wallet.findUnique({ where: { userId: user.id } });
  if (wallet?.status === "FROZEN") blockers.push({ code: "WALLET_FROZEN" });
  return blockers;
}

async function prepare(ctx: Context, user: User, methodId: string, amount: string) {
  const method = await ctx.db.withdrawalMethod.findFirst({ where: { id: methodId, userId: user.id, archivedAt: null }, include: { channel: true } });
  if (!method) throw notFound("Moyen de retrait");
  const { channel } = method;
  if (!(await channelAvailable(ctx, channel, user.country))) throw conflict("CHANNEL_UNAVAILABLE", "Ce moyen de retrait n'est plus proposé dans votre pays");
  const amountMicros = parseUsd(amount);
  const feeMicros = channel.feeFixedMicros + applyBps(amountMicros, channel.feeBps);
  const netMicros = amountMicros - feeMicros;
  const rate = await currentRate(ctx, channel.currency);
  const rateApplied = rateWithMargin(rate.rate, channel.fxMarginBps);
  return {
    method,
    channel,
    amountMicros,
    feeMicros,
    netMicros,
    rateId: rate.id,
    rateSource: rate.source,
    rateDate: rate.fetchedAt,
    rateApplied,
    payoutAmount: netMicros > 0n ? convertFromUsd(netMicros, rateApplied, channel.currency) : "0",
  };
}

async function amountBlockers(ctx: Context, user: User, quote: Awaited<ReturnType<typeof prepare>>): Promise<Blocker[]> {
  const { channel, method, amountMicros, netMicros } = quote;
  const blockers: Blocker[] = [];
  const now = ctx.now();
  if (amountMicros < channel.minMicros) blockers.push({ code: "BELOW_MINIMUM", details: { minimum: channel.minMicros.toString() } });
  if (amountMicros > channel.maxMicros) blockers.push({ code: "ABOVE_MAXIMUM", details: { maximum: channel.maxMicros.toString() } });
  if (netMicros <= 0n) blockers.push({ code: "FEES_TOO_HIGH" });
  if (method.usableFrom > now) blockers.push({ code: "METHOD_COOLDOWN", details: { until: method.usableFrom.toISOString() } });
  const level = await verificationLevel(ctx.db, user);
  if (level < channel.requiredLevel) blockers.push({ code: "LEVEL_REQUIRED", details: { required: channel.requiredLevel, current: level } });

  const sum = async (since: Date, channelCode?: string) =>
    (await ctx.db.withdrawal.aggregate({ where: { userId: user.id, channelCode, status: { in: [...OPEN] }, createdAt: { gte: since } }, _sum: { amountMicros: true }, _count: true }));
  const day = new Date(now.getTime() - 86_400_000);
  const [today, todayChannel, month, year] = await Promise.all([sum(day), sum(day, channel.code), sum(new Date(now.getTime() - 30 * 86_400_000), channel.code), sum(new Date(now.getTime() - 365 * 86_400_000))]);
  if (today._count >= (await ctx.settings.get("withdrawals.dailyCount"))) blockers.push({ code: "DAILY_COUNT" });
  if ((todayChannel._sum.amountMicros ?? 0n) + amountMicros > channel.dailyMaxMicros) blockers.push({ code: "DAILY_LIMIT", details: { limit: channel.dailyMaxMicros.toString() } });
  if ((month._sum.amountMicros ?? 0n) + amountMicros > channel.monthlyMaxMicros) blockers.push({ code: "MONTHLY_LIMIT", details: { limit: channel.monthlyMaxMicros.toString() } });
  const identityAbove = parseUsd(await ctx.settings.get("withdrawals.identityAbove"));
  if ((year._sum.amountMicros ?? 0n) + amountMicros > identityAbove && level < VERIFICATION_LEVELS.IDENTITY) blockers.push({ code: "IDENTITY_REQUIRED", details: { limit: identityAbove.toString() } });
  return blockers;
}

/** Devis affiché avant confirmation : frais, taux et montant reçu, sans engagement. */
export async function quoteWithdrawal(ctx: Context, user: User, input: { methodId: string; amount: string }) {
  const quote = await prepare(ctx, user, input.methodId, input.amount);
  const funds = await balances(ctx.db, user.id);
  const blockers = [...(await accountBlockers(ctx, user)), ...(await amountBlockers(ctx, user, quote))];
  if (quote.amountMicros > funds.available) blockers.push({ code: "INSUFFICIENT_FUNDS" });
  return {
    amountMicros: quote.amountMicros,
    feeMicros: quote.feeMicros,
    netMicros: quote.netMicros,
    currency: quote.channel.currency,
    payoutAmount: quote.payoutAmount,
    rate: quote.rateApplied,
    rateSource: quote.rateSource,
    rateDate: quote.rateDate,
    etaHours: quote.channel.etaHours,
    blockers,
  };
}

export async function requestWithdrawal(ctx: Context, user: User, input: z.output<typeof withdrawalRequestSchema>, origin: Origin) {
  // Double clic ou reprise réseau : la même demande renvoie le même retrait.
  const same = await ctx.db.withdrawal.findUnique({ where: { userId_clientKey: { userId: user.id, clientKey: input.clientKey } } });
  if (same) return same;
  await enforceLimit(ctx.store, "withdrawal", user.id, 12, 3600);
  // Le retrait ne part que vers une méthode déjà confirmée : le code n'est
  // exigé que si le titulaire a activé la double authentification.
  if (user.mfaEnabledAt) await reauthenticate(ctx, user, { code: input.code });

  const quote = await prepare(ctx, user, input.methodId, input.amount);
  const risk = await assessUser(ctx, user.id, "withdrawal");
  const fresh = await ctx.db.user.findUniqueOrThrow({ where: { id: user.id } });
  const first = [...(await accountBlockers(ctx, fresh)), ...(await amountBlockers(ctx, fresh, quote))][0];
  if (first) throw new DomainError(first.code, "Ce retrait ne remplit pas les conditions", 422, first.details);

  const reasons: string[] = [];
  if (risk.level === "HIGH" || risk.level === "CRITICAL") reasons.push("RISK");
  const shared = await ctx.db.withdrawalMethod.count({ where: { destinationHash: quote.method.destinationHash, userId: { not: user.id }, user: { status: { not: "DELETED" } } } });
  if (shared > 0) reasons.push("SHARED_DESTINATION");
  const alerts = await ctx.db.fraudEvent.count({ where: { userId: user.id, status: { in: ["OPEN", "REVIEWING"] }, level: { in: ["HIGH", "CRITICAL"] } } });
  if (alerts > 0) reasons.push("OPEN_ALERTS");

  const automatic =
    reasons.length === 0 && quote.channel.mode === "AUTOMATIC" && quote.amountMicros < parseUsd(await ctx.settings.get("withdrawals.autoApproveBelow"));
  const dailyCount = await ctx.settings.get("withdrawals.dailyCount");

  const withdrawal = await transact(ctx, async (tx) => {
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: user.id } });
    // Le verrou du portefeuille rend les contrôles ci-dessous fiables face à
    // deux demandes envoyées au même instant.
    await lockRow(tx, "wallets", wallet.id);
    const repeated = await tx.withdrawal.findUnique({ where: { userId_clientKey: { userId: user.id, clientKey: input.clientKey } } });
    if (repeated) return repeated;
    if ((await balances(tx, user.id)).available < quote.amountMicros) throw new DomainError("INSUFFICIENT_FUNDS", "Solde insuffisant", 422);
    const recent = await tx.withdrawal.count({ where: { userId: user.id, status: { in: [...OPEN] }, createdAt: { gte: new Date(ctx.now().getTime() - 86_400_000) } } });
    if (recent >= dailyCount) throw new DomainError("DAILY_COUNT", "Nombre de retraits quotidiens atteint", 422);

    const status = reasons.length ? ("IN_REVIEW" as const) : automatic ? ("APPROVED" as const) : ("REQUESTED" as const);
    const created = await tx.withdrawal.create({
      data: {
        reference: reference("RET"),
        userId: user.id,
        methodId: quote.method.id,
        channelCode: quote.channel.code,
        amountMicros: quote.amountMicros,
        feeMicros: quote.feeMicros,
        netMicros: quote.netMicros,
        payoutCurrency: quote.channel.currency,
        payoutAmount: quote.payoutAmount,
        rateApplied: quote.rateApplied,
        exchangeRateId: quote.rateId,
        holderName: quote.method.holderName,
        destinationEnc: quote.method.destinationEnc,
        destinationMask: quote.method.destinationMask,
        status,
        riskLevel: risk.level,
        reviewReasons: reasons,
        clientKey: input.clientKey,
        approvedAt: automatic ? ctx.now() : null,
      },
    });
    await tx.withdrawalEvent.create({ data: { withdrawalId: created.id, toStatus: status, note: automatic ? "Approuvé automatiquement : montant sous le seuil" : null } });
    await post(tx, {
      type: "WITHDRAWAL_RESERVE",
      key: `withdrawal:reserve:${created.id}`,
      description: `Retrait ${created.reference}`,
      userId: user.id,
      withdrawalId: created.id,
      lines: [debit(account.available(user.id), quote.amountMicros), credit(account.locked(user.id), quote.amountMicros)],
    });
    await audit(tx, { actorId: user.id, action: "withdrawal.request", entity: "withdrawal", entityId: created.id, after: { amount: quote.amountMicros, channel: quote.channel.code, status }, origin });
    return created;
  });

  await notify(ctx, {
    userId: user.id,
    type: "WITHDRAWAL_REQUESTED",
    params: { amount: withdrawal.amountMicros.toString(), reference: withdrawal.reference, destination: withdrawal.destinationMask },
    link: `/app/withdrawals/${withdrawal.id}`,
    dedupeKey: `withdrawal-requested:${withdrawal.id}`,
  });
  if (withdrawal.status === "APPROVED") await ctx.queue.add("payouts", "payouts.send", { withdrawalId: withdrawal.id }, { jobId: `payout:${withdrawal.id}:1` });
  return withdrawal;
}

import type { campaignSchema, payoutChannelCreateSchema, payoutChannelSchema, rewardRuleSchema, settlementSchema, treasurySchema, z } from "@taskora/validation";
import { parseUsd, type DestinationType } from "@taskora/shared";
import { credit, debit, post, system, systemBalances, transact } from "../ledger/ledger.js";
import { repriceOffers } from "../offers/sync.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";

/**
 * Versement reçu d'un partenaire. C'est le seul moment où une créance devient
 * de la trésorerie : l'annonce d'une conversion n'est jamais un encaissement
 * (CDC 8.2, 32). L'écart avec le montant attendu reste visible.
 */
export async function recordSettlement(ctx: Context, input: z.output<typeof settlementSchema>, actor: Actor): Promise<{ id: string }> {
  const received = parseUsd(input.received);
  const expected = parseUsd(input.expected);
  if (input.periodStart > input.periodEnd) throw new DomainError("INVALID_PERIOD", "Période invalide", 422, { field: "periodEnd" });
  const partner = await ctx.db.partner.findUnique({ where: { id: input.partnerId } });
  if (!partner || partner.internal) throw notFound("Partenaire");
  const receivable = { kind: "PARTNER_RECEIVABLE" as const, partnerId: partner.id };
  const gap = expected - received;
  try {
    return await transact(ctx, async (tx) => {
      const settlement = await tx.partnerSettlement.create({
        data: {
          partnerId: partner.id,
          periodStart: new Date(`${input.periodStart}T00:00:00Z`),
          periodEnd: new Date(`${input.periodEnd}T00:00:00Z`),
          expectedMicros: expected,
          receivedMicros: received,
          reference: input.reference,
          note: input.note,
          recordedBy: actor.id,
          receivedAt: new Date(`${input.receivedAt}T00:00:00Z`),
        },
      });
      if (expected > 0n || received > 0n) {
        const operation = await post(tx, {
          type: "PARTNER_SETTLEMENT",
          key: `settlement:${settlement.id}`,
          description: `Versement ${partner.name}, ${input.reference}`,
          actorId: actor.id,
          lines: [
            debit(system("CASH"), received),
            // Manque à gagner au débit, surplus au crédit.
            gap >= 0n ? debit(system("SETTLEMENT_VARIANCE"), gap) : credit(system("SETTLEMENT_VARIANCE"), -gap),
            credit(receivable, expected),
          ],
          metadata: { partnerId: partner.id },
        });
        await tx.partnerSettlement.update({ where: { id: settlement.id }, data: { ledgerTransactionId: operation.id } });
      }
      await audit(tx, { actorId: actor.id, action: "settlement.record", entity: "partner_settlement", entityId: settlement.id, after: { partner: partner.slug, expected, received, reference: input.reference }, origin: actor });
      return { id: settlement.id };
    });
  } catch (error) {
    if (isUniqueViolation(error, "reference")) throw conflict("SETTLEMENT_EXISTS", "Ce versement est déjà enregistré");
    throw error;
  }
}

/** Apport ou retrait de fonds propres, et frais de paiement constatés après coup. */
export async function recordTreasury(ctx: Context, input: z.output<typeof treasurySchema>, actor: Actor): Promise<{ reference: string }> {
  const amount = parseUsd(input.amount);
  if (amount === 0n) throw new DomainError("INVALID_AMOUNT", "Le montant ne peut pas être nul", 422, { field: "amount" });
  const cash = system("CASH");
  const lines =
    input.kind === "CAPITAL_IN"
      ? [debit(cash, amount), credit(system("CAPITAL"), amount)]
      : input.kind === "CAPITAL_OUT"
        ? [debit(system("CAPITAL"), amount), credit(cash, amount)]
        : [debit(system("PAYOUT_COSTS"), amount), credit(cash, amount)];
  return transact(ctx, async (tx) => {
    const operation = await post(tx, {
      type: input.kind === "PAYOUT_COST" ? "PAYOUT_COST" : "TREASURY",
      key: `treasury:${input.kind}:${input.reference}`,
      description: input.reason,
      actorId: actor.id,
      lines,
    });
    if (!operation.created) throw conflict("TREASURY_EXISTS", "Une opération porte déjà cette référence");
    await audit(tx, { actorId: actor.id, action: "treasury.record", entity: "ledger_transaction", entityId: operation.id, after: { kind: input.kind, amount, reference: input.reference }, reason: input.reason, origin: actor });
    return { reference: operation.reference };
  });
}

/**
 * Ce que Taskora doit, face à ce qu'elle détient réellement. Le taux de
 * couverture est l'indicateur à surveiller avant d'approuver des retraits.
 */
export async function treasuryPosition(ctx: Context) {
  const totals = await systemBalances(ctx.db);
  const liabilities = totals.USER_AVAILABLE + totals.USER_LOCKED;
  return {
    cash: totals.CASH,
    owedAvailable: totals.USER_AVAILABLE,
    owedLocked: totals.USER_LOCKED,
    owedPending: totals.USER_PENDING,
    receivable: totals.PARTNER_RECEIVABLE,
    unconfirmed: totals.PARTNER_UNCONFIRMED,
    commission: totals.COMMISSION,
    commissionUnconfirmed: totals.COMMISSION_UNCONFIRMED,
    reserve: totals.RESERVE,
    reserveUnconfirmed: totals.RESERVE_UNCONFIRMED,
    fees: totals.WITHDRAWAL_FEES,
    payoutCosts: totals.PAYOUT_COSTS,
    promotions: totals.PROMOTION_EXPENSE,
    tasks: totals.TASK_EXPENSE,
    adjustments: totals.ADJUSTMENTS,
    variance: totals.SETTLEMENT_VARIANCE,
    capital: totals.CAPITAL,
    coverageBps: liabilities > 0n ? Number((totals.CASH * 10_000n) / liabilities) : null,
  };
}

// --- Règles de partage ------------------------------------------------------

export async function saveRule(ctx: Context, id: string | null, input: z.output<typeof rewardRuleSchema>, actor: Actor): Promise<{ id: string }> {
  const optional = (value: string | null | undefined) => (value === null || value === undefined ? null : parseUsd(value));
  const data = {
    label: input.label,
    partnerId: input.partnerId ?? null,
    categoryCode: input.categoryCode ?? null,
    offerId: input.offerId ?? null,
    userBps: input.userBps,
    reserveBps: input.reserveBps,
    fixedUserMicros: optional(input.fixedUser),
    minUserMicros: optional(input.minUser),
    maxUserMicros: optional(input.maxUser),
    startsAt: input.startsAt ? new Date(input.startsAt) : null,
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
    active: input.active,
  };
  const saved = await ctx.db.$transaction(async (tx) => {
    const before = id ? await tx.rewardRule.findUnique({ where: { id } }) : null;
    if (id && !before) throw notFound("Règle");
    const rule = id ? await tx.rewardRule.update({ where: { id }, data }) : await tx.rewardRule.create({ data: { ...data, createdBy: actor.id } });
    await audit(tx, { actorId: actor.id, action: id ? "reward_rule.update" : "reward_rule.create", entity: "reward_rule", entityId: rule.id, before: before ?? undefined, after: rule, reason: input.reason, origin: actor });
    return rule;
  });
  // Les montants affichés suivent la règle ; les récompenses déjà créées, non (CDC 8).
  await repriceOffers(ctx);
  return { id: saved.id };
}

// --- Campagnes --------------------------------------------------------------

export async function saveCampaign(ctx: Context, id: string | null, input: z.output<typeof campaignSchema>, actor: Actor): Promise<{ id: string }> {
  const budgetMicros = parseUsd(input.budget);
  const data = {
    code: input.code,
    nameFr: input.nameFr,
    nameEn: input.nameEn,
    bonusBps: input.bonusBps,
    bonusMicros: parseUsd(input.bonus),
    categories: input.categories,
    partnerIds: input.partnerIds,
    countries: input.countries,
    budgetMicros,
    startsAt: new Date(input.startsAt),
    endsAt: new Date(input.endsAt),
    active: input.active,
  };
  if (data.bonusBps === 0 && data.bonusMicros === 0n) throw new DomainError("INVALID_AMOUNT", "Indiquez un bonus", 422, { field: "bonus" });
  try {
    return await ctx.db.$transaction(async (tx) => {
      const before = id ? await tx.campaign.findUnique({ where: { id } }) : null;
      if (id && !before) throw notFound("Campagne");
      if (before && budgetMicros < before.spentMicros) throw new DomainError("BUDGET_SPENT", "Le budget ne peut pas descendre sous le montant déjà dépensé", 422, { field: "budget" });
      const campaign = id ? await tx.campaign.update({ where: { id }, data }) : await tx.campaign.create({ data: { ...data, createdBy: actor.id } });
      await audit(tx, { actorId: actor.id, action: id ? "campaign.update" : "campaign.create", entity: "campaign", entityId: campaign.id, before: before ?? undefined, after: campaign, origin: actor });
      return { id: campaign.id };
    });
  } catch (error) {
    if (isUniqueViolation(error, "code")) throw conflict("CODE_TAKEN", "Ce code est déjà utilisé");
    throw error;
  }
}

// --- Moyens de retrait ------------------------------------------------------

function providerOf(ctx: Context, key: string) {
  const provider = ctx.payouts.list().find((item) => item.key === key);
  if (!provider) throw new DomainError("UNKNOWN_PROVIDER", "Prestataire inconnu", 422, { field: "provider" });
  return provider;
}

export async function createChannel(ctx: Context, input: z.output<typeof payoutChannelCreateSchema>, actor: Actor): Promise<void> {
  providerOf(ctx, input.provider);
  try {
    await ctx.db.$transaction(async (tx) => {
      const channel = await tx.payoutChannel.create({
        data: { ...input, minMicros: parseUsd("5"), maxMicros: parseUsd("100"), dailyMaxMicros: parseUsd("100"), monthlyMaxMicros: parseUsd("500") },
      });
      await audit(tx, { actorId: actor.id, action: "payout_channel.create", entity: "payout_channel", entityId: channel.code, after: channel, origin: actor });
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("CODE_TAKEN", "Ce code est déjà utilisé");
    throw error;
  }
}

export async function updateChannel(ctx: Context, code: string, input: z.output<typeof payoutChannelSchema>, actor: Actor): Promise<void> {
  const { reason, min, max, dailyMax, monthlyMax, feeFixed, operationalConfirmed, ...rest } = input;
  await ctx.db.$transaction(async (tx) => {
    const before = await tx.payoutChannel.findUnique({ where: { code } });
    if (!before) throw notFound("Moyen de retrait");
    const provider = providerOf(ctx, rest.provider ?? before.provider);
    const mode = rest.mode ?? before.mode;
    if (mode === "AUTOMATIC" && (!provider.automatic || !provider.isConfigured() || !provider.supports(before.destinationType as DestinationType, before.currency))) {
      throw new DomainError("PROVIDER_NOT_READY", "Ce prestataire n'est pas configuré pour des paiements automatiques", 422, { field: "mode" });
    }
    const confirmed = operationalConfirmed === undefined ? Boolean(before.operationalConfirmedAt) : operationalConfirmed;
    const enabled = rest.enabled ?? before.enabled;
    // Proposer un moyen que personne n'a vu fonctionner reviendrait à promettre un paiement (CDC 31.20).
    if (enabled && !confirmed) throw new DomainError("CHANNEL_UNCONFIRMED", "Confirmez d'abord qu'un virement réel a abouti par ce moyen", 422, { field: "operationalConfirmed" });
    const after = await tx.payoutChannel.update({
      where: { code },
      data: {
        ...rest,
        minMicros: min === undefined ? undefined : parseUsd(min),
        maxMicros: max === undefined ? undefined : parseUsd(max),
        dailyMaxMicros: dailyMax === undefined ? undefined : parseUsd(dailyMax),
        monthlyMaxMicros: monthlyMax === undefined ? undefined : parseUsd(monthlyMax),
        feeFixedMicros: feeFixed === undefined ? undefined : parseUsd(feeFixed),
        ...(operationalConfirmed === undefined || operationalConfirmed === Boolean(before.operationalConfirmedAt)
          ? {}
          : { operationalConfirmedAt: operationalConfirmed ? ctx.now() : null, operationalConfirmedBy: operationalConfirmed ? actor.id : null }),
      },
    });
    if (after.minMicros > after.maxMicros) throw new DomainError("INVALID_AMOUNT", "Le minimum dépasse le maximum", 422, { field: "min" });
    await audit(tx, { actorId: actor.id, action: "payout_channel.update", entity: "payout_channel", entityId: code, before, after, reason, origin: actor });
  });
}

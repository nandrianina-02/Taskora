import type { LedgerAccountKind, LedgerTransactionType, Prisma } from "@taskora/database";
import { microsToDecimal, parseUsd, type Locale } from "@taskora/shared";
import type { transactionsQuery, z } from "@taskora/validation";
import { balances } from "../ledger/ledger.js";
import type { Context } from "../platform/context.js";
import { notFound } from "../platform/errors.js";
import { toCsv } from "../reports/tables.js";

const USER_KINDS = { available: "USER_AVAILABLE", pending: "USER_PENDING", locked: "USER_LOCKED" } as const satisfies Record<string, LedgerAccountKind>;

const EARNING_TYPES: LedgerTransactionType[] = ["REWARD_RELEASE", "BONUS", "REFERRAL_BONUS", "ADJUSTMENT"];

/**
 * Tout est déduit du registre : le total gagné, par exemple, est la somme des
 * crédits moins les annulations, jamais un compteur entretenu à côté.
 */
export async function walletSummary(ctx: Context, userId: string) {
  const [funds, wallet, flows, withdrawn, blocked] = await Promise.all([
    balances(ctx.db, userId),
    ctx.db.wallet.findUnique({ where: { userId } }),
    ctx.db.$queryRaw<Array<{ type: LedgerTransactionType; total: bigint }>>`
      SELECT t.type, SUM(CASE e.direction WHEN 'CREDIT' THEN e."amountMicros" ELSE -e."amountMicros" END)::bigint AS total
      FROM ledger_entries e
      JOIN ledger_accounts a ON a.id = e."accountId"
      JOIN ledger_transactions t ON t.id = e."transactionId"
      WHERE a."userId" = ${userId} AND a.kind = 'USER_AVAILABLE'
      GROUP BY t.type`,
    ctx.db.withdrawal.aggregate({ where: { userId, status: "PAID" }, _sum: { amountMicros: true }, _count: true }),
    ctx.db.withdrawal.count({ where: { userId, status: { in: ["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING"] } } }),
  ]);
  const earned = flows.filter((flow) => EARNING_TYPES.includes(flow.type) || flow.type === "REWARD_REVERSAL").reduce((sum, flow) => sum + BigInt(flow.total), 0n);
  return {
    currency: wallet?.currency ?? "USD",
    status: wallet?.status ?? "ACTIVE",
    frozenReason: wallet?.frozenReason ?? null,
    availableMicros: funds.available,
    pendingMicros: funds.pending,
    lockedMicros: funds.locked,
    earnedMicros: earned,
    withdrawnMicros: withdrawn._sum.amountMicros ?? 0n,
    withdrawalsPaid: withdrawn._count,
    withdrawalsOpen: blocked,
  };
}

type Query = Partial<z.output<typeof transactionsQuery>>;

function transactionsWhere(userId: string, query: Query): Prisma.LedgerTransactionWhereInput {
  const kinds = query.status ? [USER_KINDS[query.status]] : Object.values(USER_KINDS);
  const amount = { gte: query.min ? parseUsd(query.min) : undefined, lte: query.max ? parseUsd(query.max) : undefined };
  return {
    ...(query.type?.length ? { type: { in: query.type as LedgerTransactionType[] } } : {}),
    ...(query.reference ? { reference: { contains: query.reference, mode: "insensitive" as const } } : {}),
    createdAt: { gte: query.from ? new Date(`${query.from}T00:00:00Z`) : undefined, lte: query.to ? new Date(`${query.to}T23:59:59.999Z`) : undefined },
    entries: { some: { account: { userId, kind: { in: kinds } }, amountMicros: amount } },
  };
}

type Row = Prisma.LedgerTransactionGetPayload<{ include: { entries: { include: { account: { select: { kind: true; userId: true } } } } } }>;

/** Effet d'une opération sur chacun des trois soldes du titulaire. */
function movement(row: Row, userId: string) {
  const change = (kind: LedgerAccountKind) =>
    row.entries
      .filter((entry) => entry.account.userId === userId && entry.account.kind === kind)
      .reduce((sum, entry) => sum + (entry.direction === "CREDIT" ? entry.amountMicros : -entry.amountMicros), 0n);
  const available = change("USER_AVAILABLE");
  const pending = change("USER_PENDING");
  const locked = change("USER_LOCKED");
  const net = available + pending + locked;
  return {
    id: row.id,
    reference: row.reference,
    type: row.type,
    description: row.description,
    createdAt: row.createdAt,
    availableMicros: available,
    pendingMicros: pending,
    lockedMicros: locked,
    // Un transfert entre deux de ses soldes a une somme nulle : on montre alors
    // la part qui devient disponible ou réservée.
    amountMicros: net !== 0n ? net : available !== 0n ? available : locked,
    withdrawalId: row.withdrawalId,
    rewardId: row.rewardId,
  };
}

const WITH_ENTRIES = { entries: { include: { account: { select: { kind: true, userId: true } } } } } as const;

export async function listTransactions(ctx: Context, userId: string, query: z.output<typeof transactionsQuery>) {
  const where = transactionsWhere(userId, query);
  const [rows, total] = await Promise.all([
    ctx.db.ledgerTransaction.findMany({ where, include: WITH_ENTRIES, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (query.page - 1) * query.perPage, take: query.perPage }),
    ctx.db.ledgerTransaction.count({ where }),
  ]);
  return { items: rows.map((row) => movement(row, userId)), total, page: query.page, perPage: query.perPage };
}

export async function readTransaction(ctx: Context, userId: string, id: string) {
  const row = await ctx.db.ledgerTransaction.findFirst({ where: { id, entries: { some: { account: { userId } } } }, include: WITH_ENTRIES });
  if (!row) throw notFound("Opération");
  const balancesAfter = row.entries.filter((entry) => entry.account.userId === userId).map((entry) => ({ kind: entry.account.kind, balanceMicros: entry.balanceAfterMicros }));
  const reward = row.rewardId
    ? await ctx.db.reward.findUnique({ where: { id: row.rewardId }, include: { partner: { select: { name: true, internal: true } }, conversion: { select: { id: true, reference: true, offerTitle: true, goalName: true, occurredAt: true, status: true } } } })
    : null;
  const withdrawal = row.withdrawalId ? await ctx.db.withdrawal.findUnique({ where: { id: row.withdrawalId }, select: { id: true, reference: true, status: true, destinationMask: true, feeMicros: true, netMicros: true, payoutAmount: true, payoutCurrency: true } }) : null;
  return {
    ...movement(row, userId),
    balancesAfter,
    reward: reward && {
      id: reward.id,
      status: reward.status,
      title: reward.conversion.offerTitle,
      goalName: reward.conversion.goalName,
      partner: reward.partner.name,
      internal: reward.partner.internal,
      conversionId: reward.conversion.id,
      conversionReference: reward.conversion.reference,
      occurredAt: reward.conversion.occurredAt,
      // La répartition complète est montrée au membre : c'est l'engagement du site public.
      grossMicros: reward.grossMicros,
      userMicros: reward.userMicros,
      bonusMicros: reward.bonusMicros,
      reserveMicros: reward.reserveMicros,
      commissionMicros: reward.commissionMicros,
    },
    withdrawal,
  };
}

const TYPE_LABELS: Record<LedgerTransactionType, { fr: string; en: string }> = {
  REWARD_HOLD: { fr: "Récompense en attente", en: "Pending reward" },
  REWARD_RELEASE: { fr: "Récompense disponible", en: "Reward available" },
  REWARD_CANCEL: { fr: "Récompense annulée", en: "Reward cancelled" },
  REWARD_REVERSAL: { fr: "Récompense reprise", en: "Reward reversed" },
  BONUS: { fr: "Bonus", en: "Bonus" },
  REFERRAL_BONUS: { fr: "Bonus de parrainage", en: "Referral bonus" },
  WITHDRAWAL_RESERVE: { fr: "Retrait demandé", en: "Withdrawal requested" },
  WITHDRAWAL_PAYMENT: { fr: "Retrait payé", en: "Withdrawal paid" },
  WITHDRAWAL_REFUND: { fr: "Retrait restitué", en: "Withdrawal refunded" },
  PARTNER_SETTLEMENT: { fr: "Versement partenaire", en: "Partner settlement" },
  ADJUSTMENT: { fr: "Ajustement", en: "Adjustment" },
  PAYOUT_COST: { fr: "Frais de paiement", en: "Payout cost" },
  TREASURY: { fr: "Trésorerie", en: "Treasury" },
};
export const transactionLabel = (type: LedgerTransactionType, locale: Locale): string => TYPE_LABELS[type][locale];

/** Export limité à 20 000 lignes : au-delà, mieux vaut filtrer par période. */
export async function exportTransactions(ctx: Context, userId: string, query: Query, locale: Locale): Promise<string> {
  const rows = await ctx.db.ledgerTransaction.findMany({ where: transactionsWhere(userId, query), include: WITH_ENTRIES, orderBy: { createdAt: "asc" }, take: 20_000 });
  const header =
    locale === "fr"
      ? ["Référence", "Date (UTC)", "Type", "Description", "Disponible (USD)", "En attente (USD)", "Bloqué (USD)"]
      : ["Reference", "Date (UTC)", "Type", "Description", "Available (USD)", "Pending (USD)", "Locked (USD)"];
  return toCsv(
    header,
    rows.map((row) => {
      const item = movement(row, userId);
      return [item.reference, item.createdAt.toISOString(), transactionLabel(item.type, locale), item.description, microsToDecimal(item.availableMicros), microsToDecimal(item.pendingMicros), microsToDecimal(item.lockedMicros)];
    }),
  );
}

// --- Retraits et conversions du titulaire -----------------------------------

const withdrawalView = { id: true, reference: true, channelCode: true, amountMicros: true, feeMicros: true, netMicros: true, payoutCurrency: true, payoutAmount: true, rateApplied: true, holderName: true, destinationMask: true, status: true, rejectionReason: true, createdAt: true, paidAt: true, closedAt: true, channel: { select: { nameFr: true, nameEn: true, etaHours: true } } } as const;

export async function listWithdrawals(ctx: Context, userId: string, query: { page: number; perPage: number }) {
  const where = { userId };
  const [items, total] = await Promise.all([
    ctx.db.withdrawal.findMany({ where, select: withdrawalView, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage }),
    ctx.db.withdrawal.count({ where }),
  ]);
  return { items, total, page: query.page, perPage: query.perPage };
}

export async function readWithdrawal(ctx: Context, userId: string, id: string) {
  const row = await ctx.db.withdrawal.findFirst({
    where: { id, userId },
    select: { ...withdrawalView, exchangeRate: { select: { source: true, fetchedAt: true } }, events: { orderBy: { createdAt: "asc" }, select: { id: true, toStatus: true, createdAt: true } }, payments: { where: { status: "SUCCEEDED" }, select: { providerRef: true, updatedAt: true } } },
  });
  if (!row) throw notFound("Retrait");
  const { payments, ...rest } = row;
  return { ...rest, payment: payments[0] ?? null };
}

const conversionView = (conversion: Prisma.ConversionGetPayload<{ include: { reward: true; partner: { select: { name: true } }; offer: { select: { categoryCode: true } } } }>) => ({
  id: conversion.id,
  reference: conversion.reference,
  title: conversion.offerTitle,
  goalName: conversion.goalName,
  partner: conversion.partner.name,
  category: conversion.offer?.categoryCode ?? null,
  status: conversion.status,
  contested: conversion.contested,
  rewardMicros: conversion.reward ? conversion.reward.userMicros + conversion.reward.bonusMicros : 0n,
  rewardStatus: conversion.reward?.status ?? null,
  availableAt: conversion.reward?.availableAt ?? null,
  createdAt: conversion.createdAt,
  validatedAt: conversion.validatedAt,
});

const CONVERSION_INCLUDE = { reward: true, partner: { select: { name: true } }, offer: { select: { categoryCode: true } } } as const;

export async function listConversions(ctx: Context, userId: string, query: { page: number; perPage: number }) {
  const where = { userId };
  const [rows, total] = await Promise.all([
    ctx.db.conversion.findMany({ where, include: CONVERSION_INCLUDE, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage }),
    ctx.db.conversion.count({ where }),
  ]);
  return { items: rows.map(conversionView), total, page: query.page, perPage: query.perPage };
}

export async function readConversion(ctx: Context, userId: string, id: string) {
  const row = await ctx.db.conversion.findFirst({ where: { id, userId }, include: { ...CONVERSION_INCLUDE, events: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, toStatus: true, createdAt: true } }, disputes: { select: { id: true, reference: true, status: true, resolution: true } } } });
  if (!row) throw notFound("Conversion");
  return { ...conversionView(row), events: row.events, disputes: row.disputes };
}

import type { Conversion, DatabaseTx, Partner, Reward } from "@taskora/database";
import { formatUsd, minBig, parseUsd } from "@taskora/shared";
import { credit, debit, post, system, transact, user, type AccountRef, type Line } from "../ledger/ledger.js";
import { lockRow, toJson, type Context } from "../platform/context.js";
import { conflict, notFound } from "../platform/errors.js";
import { notify } from "../communication/notify.js";
import { onRewardReleased } from "../growth/referrals.js";
import { campaignApplies, campaignBonus, loadRuleBook, proportional, splitReward } from "./rules.js";

interface Parts {
  gross: bigint;
  user: bigint;
  commission: bigint;
  reserve: bigint;
  bonus: bigint;
}

/**
 * D'où vient l'argent : une créance sur le partenaire, ou une charge de
 * Taskora lorsqu'elle est elle-même donneuse d'ordre.
 */
const origin = (partner: { id: string; internal: boolean }, confirmed: boolean): AccountRef =>
  partner.internal ? system("TASK_EXPENSE") : { kind: confirmed ? "PARTNER_RECEIVABLE" : "PARTNER_UNCONFIRMED", partnerId: partner.id };

function holdLines(userId: string, partner: { id: string; internal: boolean }, parts: Parts): Line[] {
  return [
    debit(origin(partner, false), parts.gross),
    debit(system("PROMOTION_EXPENSE"), parts.bonus),
    credit(user.pending(userId), parts.user + parts.bonus),
    credit(system("COMMISSION_UNCONFIRMED"), parts.commission),
    credit(system("RESERVE_UNCONFIRMED"), parts.reserve),
  ];
}

function releaseLines(userId: string, partner: { id: string; internal: boolean }, parts: Parts): Line[] {
  const lines = [
    debit(user.pending(userId), parts.user + parts.bonus),
    credit(user.available(userId), parts.user + parts.bonus),
    debit(system("COMMISSION_UNCONFIRMED"), parts.commission),
    credit(system("COMMISSION"), parts.commission),
    debit(system("RESERVE_UNCONFIRMED"), parts.reserve),
    credit(system("RESERVE"), parts.reserve),
  ];
  if (!partner.internal) lines.push(debit(origin(partner, true), parts.gross), credit(origin(partner, false), parts.gross));
  return lines;
}

function reverseLines(userId: string, partner: { id: string; internal: boolean }, parts: Parts, released: boolean): Line[] {
  return [
    credit(origin(partner, released), parts.gross),
    credit(system("PROMOTION_EXPENSE"), parts.bonus),
    debit(released ? user.available(userId) : user.pending(userId), parts.user + parts.bonus),
    debit(system(released ? "COMMISSION" : "COMMISSION_UNCONFIRMED"), parts.commission),
    debit(system(released ? "RESERVE" : "RESERVE_UNCONFIRMED"), parts.reserve),
  ];
}

/** Ce qui reste d'une récompense après ses annulations partielles. */
async function remaining(tx: DatabaseTx, reward: Reward): Promise<Parts> {
  const done = await tx.rewardReversal.aggregate({
    where: { rewardId: reward.id },
    _sum: { grossMicros: true, amountMicros: true, commissionMicros: true, reserveMicros: true, bonusMicros: true },
  });
  return {
    gross: reward.grossMicros - (done._sum.grossMicros ?? 0n),
    user: reward.userMicros - (done._sum.amountMicros ?? 0n),
    commission: reward.commissionMicros - (done._sum.commissionMicros ?? 0n),
    reserve: reward.reserveMicros - (done._sum.reserveMicros ?? 0n),
    bonus: reward.bonusMicros - (done._sum.bonusMicros ?? 0n),
  };
}

/** Réserve le bonus sur le budget de la campagne, ou renonce s'il est épuisé. */
async function claimCampaign(tx: DatabaseTx, target: { partnerId: string; categoryCode: string | null; offerId: string | null; country: string }, userMicros: bigint, now: Date) {
  const candidates = await tx.campaign.findMany({ where: { active: true, startsAt: { lte: now }, endsAt: { gt: now } }, orderBy: { createdAt: "asc" } });
  const eligible = candidates.filter((campaign) => campaignApplies(campaign, target, now));
  const best = eligible.sort((a, b) => Number(campaignBonus(b, userMicros) - campaignBonus(a, userMicros)))[0];
  if (!best) return null;
  await lockRow(tx, "campaigns", best.id);
  const fresh = await tx.campaign.findUniqueOrThrow({ where: { id: best.id } });
  const bonus = minBig(campaignBonus(fresh, userMicros), fresh.budgetMicros - fresh.spentMicros);
  if (bonus <= 0n) return null;
  await tx.campaign.update({ where: { id: fresh.id }, data: { spentMicros: { increment: bonus } } });
  return { id: fresh.id, bonus };
}

export async function createReward(
  ctx: Context,
  tx: DatabaseTx,
  conversion: Conversion,
  partner: Partner,
  options: { categoryCode: string | null; country: string; review: boolean },
): Promise<Reward | null> {
  if (conversion.grossMicros <= 0n) return null;
  const now = ctx.now();
  const target = { partnerId: partner.id, categoryCode: options.categoryCode, offerId: conversion.offerId, country: options.country };
  const rule = partner.internal
    ? { id: null, label: "Mission interne", userBps: 10_000, reserveBps: 0, fixedUserMicros: null, minUserMicros: null, maxUserMicros: null }
    : (await loadRuleBook(tx, ctx.settings, now)).for(target);
  const split = splitReward(conversion.grossMicros, rule);
  const campaign = await claimCampaign(tx, target, split.user, now);
  const holdDays = partner.holdDays + (options.review ? await ctx.settings.get("rewards.reviewHoldDays") : 0);
  const reward = await tx.reward.create({
    data: {
      conversionId: conversion.id,
      userId: conversion.userId,
      partnerId: partner.id,
      offerId: conversion.offerId,
      grossMicros: split.gross,
      userMicros: split.user,
      bonusMicros: campaign?.bonus ?? 0n,
      commissionMicros: split.commission,
      reserveMicros: split.reserve,
      rule: toJson(rule),
      campaignId: campaign?.id,
      status: options.review ? "UNDER_REVIEW" : "PENDING",
      availableAt: new Date(now.getTime() + holdDays * 86_400_000),
    },
  });
  await post(tx, {
    type: "REWARD_HOLD",
    key: `reward:hold:${reward.id}`,
    description: conversion.offerTitle,
    userId: conversion.userId,
    rewardId: reward.id,
    lines: holdLines(conversion.userId, partner, { ...split, bonus: reward.bonusMicros }),
  });
  return reward;
}

/** Rend une récompense disponible. Rejouable sans effet (CDC 22). */
export async function releaseReward(ctx: Context, rewardId: string, actorId: string | null = null): Promise<boolean> {
  const released = await transact(ctx, async (tx) => {
    if (!(await lockRow(tx, "rewards", rewardId))) throw notFound("Récompense");
    const reward = await tx.reward.findUniqueOrThrow({ where: { id: rewardId }, include: { partner: true, conversion: true } });
    if (reward.status === "AVAILABLE") return null;
    if (reward.status !== "PENDING" && reward.status !== "UNDER_REVIEW") throw conflict("REWARD_CLOSED", "Cette récompense est déjà close");
    const parts = await remaining(tx, reward);
    if (parts.user + parts.bonus + parts.gross > 0n) {
      await post(tx, {
        type: "REWARD_RELEASE",
        key: `reward:release:${reward.id}`,
        description: reward.conversion.offerTitle,
        userId: reward.userId,
        rewardId: reward.id,
        actorId,
        lines: releaseLines(reward.userId, reward.partner, parts),
      });
    }
    const now = ctx.now();
    await tx.reward.update({ where: { id: reward.id }, data: { status: "AVAILABLE", releasedAt: now } });
    await tx.conversion.update({ where: { id: reward.conversionId }, data: { status: "APPROVED", validatedAt: now } });
    await tx.conversionEvent.create({
      data: { conversionId: reward.conversionId, kind: "VALIDATED", fromStatus: reward.conversion.status, toStatus: "APPROVED", actorId },
    });
    if (reward.offerId) {
      await tx.userOffer.updateMany({ where: { userId: reward.userId, offerId: reward.offerId }, data: { status: "COMPLETED", completedAt: now } });
    }
    // Dix points par mission validée, plus un par tranche de dix centimes.
    await tx.user.update({ where: { id: reward.userId }, data: { xp: { increment: 10 + Number(parts.user / 100_000n) } } });
    await onRewardReleased(ctx, tx, { reward, userMicros: parts.user });
    return { reward, amount: parts.user + parts.bonus };
  });
  if (!released) return false;
  await notify(ctx, {
    userId: released.reward.userId,
    type: "REWARD_AVAILABLE",
    params: { amount: released.amount.toString(), title: released.reward.conversion.offerTitle },
    link: "/app/wallet",
    dedupeKey: `reward-available:${rewardId}`,
  });
  return true;
}

/**
 * Annule tout ou partie d'une récompense. Avant validation, la somme en attente
 * disparaît ; après, elle est reprise sur le solde disponible, qui peut alors
 * devenir négatif : la dette reste visible et se résorbe avec les gains suivants.
 */
export async function reverseReward(
  ctx: Context,
  tx: DatabaseTx,
  rewardId: string,
  input: { grossMicros?: bigint; reason: string; source: "PARTNER" | "ADMIN" | "REVIEW"; key: string; actorId?: string | null; refused?: boolean },
): Promise<{ amount: bigint; full: boolean } | null> {
  await lockRow(tx, "rewards", rewardId);
  const reward = await tx.reward.findUniqueOrThrow({ where: { id: rewardId }, include: { partner: true, conversion: true } });
  if (!["PENDING", "UNDER_REVIEW", "AVAILABLE"].includes(reward.status)) return null;
  const left = await remaining(tx, reward);
  if (left.gross <= 0n) return null;
  const removed = input.grossMicros === undefined ? left.gross : minBig(input.grossMicros, left.gross);
  if (removed <= 0n) return null;
  const full = removed === left.gross;
  const released = reward.status === "AVAILABLE";
  const parts: Parts = full
    ? left
    : (() => {
        const userPart = proportional(left.user, removed, left.gross);
        const reserve = proportional(left.reserve, removed, left.gross);
        return { gross: removed, user: userPart, reserve, commission: removed - userPart - reserve, bonus: proportional(left.bonus, removed, left.gross) };
      })();

  const original = await tx.ledgerTransaction.findUnique({ where: { idempotencyKey: `reward:${released ? "release" : "hold"}:${reward.id}` }, select: { id: true } });
  const untouched = removed === reward.grossMicros;
  const operation = await post(tx, {
    type: released ? "REWARD_REVERSAL" : "REWARD_CANCEL",
    key: `reward:reverse:${reward.id}:${input.key}`,
    description: reward.conversion.offerTitle,
    userId: reward.userId,
    rewardId: reward.id,
    // Seule une annulation totale est l'inverse exact de l'opération d'origine.
    reversesId: full && untouched ? original?.id : undefined,
    actorId: input.actorId,
    metadata: { reason: input.reason, source: input.source, full },
    lines: reverseLines(reward.userId, reward.partner, parts, released),
  });
  if (!operation.created) return null;

  const account = await tx.ledgerAccount.findFirst({ where: { userId: reward.userId, kind: "USER_AVAILABLE" }, select: { balanceMicros: true } });
  const balance = account?.balanceMicros ?? 0n;
  await tx.rewardReversal.create({
    data: {
      rewardId: reward.id,
      grossMicros: parts.gross,
      amountMicros: parts.user,
      commissionMicros: parts.commission,
      reserveMicros: parts.reserve,
      bonusMicros: parts.bonus,
      reason: input.reason,
      source: input.source,
      leftNegativeMicros: released && balance < 0n ? -balance : 0n,
      ledgerTransactionId: operation.id,
      actorId: input.actorId,
    },
  });
  if (parts.bonus > 0n && reward.campaignId && !released) {
    await tx.campaign.update({ where: { id: reward.campaignId }, data: { spentMicros: { decrement: parts.bonus } } });
  }
  if (full) {
    await tx.reward.update({ where: { id: reward.id }, data: { status: released ? "REVERSED" : input.refused ? "REFUSED" : "CANCELLED" } });
  }
  return { amount: parts.user + parts.bonus, full };
}

/** Libère les récompenses dont le délai est écoulé. Appelé toutes les dix minutes. */
export async function releaseDueRewards(ctx: Context, limit = 500): Promise<{ released: number; held: number; failed: number }> {
  const due = await ctx.db.reward.findMany({
    where: {
      status: "PENDING",
      availableAt: { lte: ctx.now() },
      conversion: { NOT: { flags: { has: "AWAITING_PARTNER" } } },
      user: { status: { in: ["ACTIVE", "LIMITED", "PENDING"] } },
    },
    orderBy: { availableAt: "asc" },
    take: limit,
    select: { id: true, user: { select: { riskLevel: true } } },
  });
  const result = { released: 0, held: 0, failed: 0 };
  for (const reward of due) {
    if (reward.user.riskLevel === "CRITICAL") {
      await ctx.db.reward.updateMany({ where: { id: reward.id, status: "PENDING" }, data: { status: "UNDER_REVIEW" } });
      result.held += 1;
      continue;
    }
    try {
      if (await releaseReward(ctx, reward.id)) result.released += 1;
    } catch (error) {
      result.failed += 1;
      ctx.logger.error({ err: error, rewardId: reward.id }, "Validation de récompense en échec");
    }
  }
  return result;
}

export async function isLargeReward(ctx: Context, micros: bigint): Promise<boolean> {
  return micros > parseUsd(await ctx.settings.get("rewards.maxSingle"));
}

export const describeAmount = (micros: bigint): string => formatUsd(micros, "fr");

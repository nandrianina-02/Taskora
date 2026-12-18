import type { DatabaseTx, Reward } from "@taskora/database";
import { applyBps, minBig, parseUsd } from "@taskora/shared";
import { credit, debit, post, system, user } from "../ledger/ledger.js";
import type { Context } from "../platform/context.js";
import { randomCode } from "../platform/crypto.js";
import { recordFraud } from "../fraud/signals.js";

export async function ensureReferralCode(tx: DatabaseTx, userId: string): Promise<string> {
  const existing = await tx.referralCode.findUnique({ where: { userId } });
  if (existing) return existing.code;
  return (await tx.referralCode.create({ data: { userId, code: randomCode(8) } })).code;
}

/**
 * Rattache un filleul. L'inscription n'est jamais refusée pour un problème de
 * parrainage : le lien est simplement écarté, avec son motif.
 */
export async function linkReferral(
  ctx: Context,
  tx: DatabaseTx,
  input: { refereeId: string; code: string | undefined; country: string; deviceHash?: string; ipHash?: string },
): Promise<string | null> {
  if (!input.code || !(await ctx.settings.flag("referral"))) return null;
  const owner = await tx.referralCode.findUnique({ where: { code: input.code }, include: { user: { include: { devices: true } } } });
  if (!owner || owner.userId === input.refereeId || !["ACTIVE", "LIMITED"].includes(owner.user.status)) return null;

  const countries = await ctx.settings.get("referral.countries");
  const sameDevice = owner.user.devices.some((device) => device.deviceHash === input.deviceHash);
  const sameIp = Boolean(input.ipHash) && owner.user.devices.some((device) => device.lastIpHash === input.ipHash);
  let reason: string | null = null;
  if (sameDevice) reason = "SAME_DEVICE";
  else if (countries.length && !countries.includes(input.country)) reason = "COUNTRY";

  const days = await ctx.settings.get("referral.durationDays");
  await tx.referral.create({
    data: {
      referrerId: owner.userId,
      refereeId: input.refereeId,
      code: owner.code,
      status: reason ? "REJECTED" : "REGISTERED",
      // Une adresse partagée n'est pas une preuve : on la note sans écarter.
      reason: reason ?? (sameIp ? "SAME_IP_OBSERVED" : null),
      expiresAt: new Date(ctx.now().getTime() + days * 86_400_000),
    },
  });
  if (sameDevice) {
    await recordFraud(tx, { userId: owner.userId, type: "SELF_REFERRAL", dedupeKey: `self-referral:${input.refereeId}`, details: { referee: input.refereeId } });
  }
  return reason ? null : owner.userId;
}

/**
 * Appelée dans la transaction qui valide une récompense : le bonus n'existe
 * donc qu'après une activité réelle et vérifiée du filleul (CDC 13).
 */
export async function onRewardReleased(ctx: Context, tx: DatabaseTx, input: { reward: Reward; userMicros: bigint }): Promise<void> {
  const referral = await tx.referral.findUnique({ where: { refereeId: input.reward.userId }, include: { referrer: true } });
  if (!referral || !["REGISTERED", "QUALIFIED"].includes(referral.status) || !(await ctx.settings.flag("referral"))) return;
  const now = ctx.now();
  if (referral.expiresAt < now) {
    await tx.referral.update({ where: { id: referral.id }, data: { status: "EXPIRED" } });
    return;
  }
  if (!["ACTIVE"].includes(referral.referrer.status) || ["HIGH", "CRITICAL"].includes(referral.referrer.riskLevel)) return;

  if (referral.status === "REGISTERED") {
    const [minEarned, minMissions, maxReferrals] = await Promise.all([
      ctx.settings.get("referral.minEarned"),
      ctx.settings.get("referral.minMissions"),
      ctx.settings.get("referral.maxReferrals"),
    ]);
    const earned = await tx.reward.aggregate({ where: { userId: input.reward.userId, status: "AVAILABLE" }, _sum: { userMicros: true }, _count: true });
    if (earned._count < minMissions || (earned._sum.userMicros ?? 0n) < parseUsd(minEarned)) return;
    const qualified = await tx.referral.count({ where: { referrerId: referral.referrerId, status: "QUALIFIED" } });
    if (qualified >= maxReferrals) {
      await tx.referral.update({ where: { id: referral.id }, data: { status: "REJECTED", reason: "LIMIT" } });
      return;
    }
    await tx.referral.update({ where: { id: referral.id }, data: { status: "QUALIFIED", qualifiedAt: now } });
    if ((await ctx.settings.get("referral.mode")) === "FIXED") {
      await pay(ctx, tx, referral, parseUsd(await ctx.settings.get("referral.fixed")), "FIXED", null);
      return;
    }
  }
  if ((await ctx.settings.get("referral.mode")) === "PERCENT") {
    // Le bonus ne dépasse jamais la commission touchée sur cette mission : le
    // parrainage ne peut pas coûter plus qu'il ne rapporte.
    const wanted = applyBps(input.userMicros, await ctx.settings.get("referral.percentBps"));
    await pay(ctx, tx, referral, minBig(wanted, input.reward.commissionMicros), "PERCENT", input.reward.id);
  }
}

async function pay(ctx: Context, tx: DatabaseTx, referral: { id: string; referrerId: string }, amount: bigint, kind: string, rewardId: string | null): Promise<void> {
  const now = ctx.now();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const paid = await tx.referralReward.aggregate({ where: { referral: { referrerId: referral.referrerId }, createdAt: { gte: monthStart } }, _sum: { amountMicros: true } });
  const allowed = minBig(amount, parseUsd(await ctx.settings.get("referral.monthlyCap")) - (paid._sum.amountMicros ?? 0n));
  if (allowed <= 0n) return;
  const operation = await post(tx, {
    type: "REFERRAL_BONUS",
    key: `referral:${referral.id}:${rewardId ?? "fixed"}`,
    description: "Bonus de parrainage",
    userId: referral.referrerId,
    lines: [debit(system("PROMOTION_EXPENSE"), allowed), credit(user.available(referral.referrerId), allowed)],
  });
  if (!operation.created) return;
  await tx.referralReward.create({ data: { referralId: referral.id, kind, amountMicros: allowed, rewardId, ledgerTransactionId: operation.id } });
  await tx.notification.createMany({
    data: [{ userId: referral.referrerId, type: "REFERRAL_REWARDED", params: { amount: allowed.toString() }, link: "/app/referral", dedupeKey: `referral:${operation.id}` }],
    skipDuplicates: true,
  });
}

export async function referralOverview(ctx: Context, userId: string) {
  const code = await ctx.db.$transaction((tx) => ensureReferralCode(tx, userId));
  const [referrals, rewards, record] = await Promise.all([
    ctx.db.referral.findMany({
      where: { referrerId: userId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, status: true, createdAt: true, qualifiedAt: true, expiresAt: true, referee: { select: { country: true, profile: { select: { firstName: true } } } }, rewards: { select: { amountMicros: true } } },
    }),
    ctx.db.referralReward.aggregate({ where: { referral: { referrerId: userId } }, _sum: { amountMicros: true } }),
    ctx.db.referralCode.findUniqueOrThrow({ where: { userId } }),
  ]);
  return {
    enabled: await ctx.settings.flag("referral"),
    code,
    visits: record.visits,
    totalMicros: rewards._sum.amountMicros ?? 0n,
    counts: {
      registered: referrals.length,
      qualified: referrals.filter((item) => item.status === "QUALIFIED").length,
    },
    conditions: {
      mode: await ctx.settings.get("referral.mode"),
      fixed: await ctx.settings.get("referral.fixed"),
      percentBps: await ctx.settings.get("referral.percentBps"),
      durationDays: await ctx.settings.get("referral.durationDays"),
      minEarned: await ctx.settings.get("referral.minEarned"),
      minMissions: await ctx.settings.get("referral.minMissions"),
      monthlyCap: await ctx.settings.get("referral.monthlyCap"),
      maxReferrals: await ctx.settings.get("referral.maxReferrals"),
    },
    // Prénom et initiale seulement : le parrain n'a pas à connaître l'identité complète.
    referrals: referrals.map((item) => ({
      id: item.id,
      name: item.referee.profile?.firstName ?? "",
      country: item.referee.country,
      status: item.status,
      createdAt: item.createdAt,
      qualifiedAt: item.qualifiedAt,
      expiresAt: item.expiresAt,
      earnedMicros: item.rewards.reduce((sum, reward) => sum + reward.amountMicros, 0n),
    })),
  };
}

import type { User } from "@taskora/database";
import type { Locale } from "@taskora/shared";
import type { PeriodInput } from "@taskora/validation";
import { listOffers } from "../offers/catalog.js";
import type { Context } from "../platform/context.js";
import { walletSummary } from "../wallet/views.js";
import { resolvePeriod, type Period } from "./period.js";

/**
 * Séries du tableau de bord (CDC 5.3). Elles lisent le registre, comme le
 * portefeuille : les deux écrans ne peuvent pas se contredire.
 */
export async function userSeries(ctx: Context, user: User, input: PeriodInput) {
  const period = resolvePeriod(input, ctx.now(), user.timezone);
  const { from, to, zone, step } = period;
  const unit = step;
  const [earnings, withdrawals, missions, categories, opening] = await Promise.all([
    ctx.db.$queryRaw<Array<{ day: string; earned: bigint; net: bigint }>>`
      SELECT to_char(date_trunc(${unit}, e."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${zone}), 'YYYY-MM-DD') AS day,
             SUM(CASE WHEN t.type IN ('REWARD_RELEASE', 'BONUS', 'REFERRAL_BONUS', 'ADJUSTMENT', 'REWARD_REVERSAL')
                      THEN CASE e.direction WHEN 'CREDIT' THEN e."amountMicros" ELSE -e."amountMicros" END ELSE 0 END)::bigint AS earned,
             SUM(CASE e.direction WHEN 'CREDIT' THEN e."amountMicros" ELSE -e."amountMicros" END)::bigint AS net
      FROM ledger_entries e
      JOIN ledger_accounts a ON a.id = e."accountId"
      JOIN ledger_transactions t ON t.id = e."transactionId"
      WHERE a."userId" = ${user.id} AND a.kind = 'USER_AVAILABLE' AND e."createdAt" >= ${from} AND e."createdAt" < ${to}
      GROUP BY 1`,
    ctx.db.$queryRaw<Array<{ day: string; total: bigint }>>`
      SELECT to_char(date_trunc(${unit}, "paidAt" AT TIME ZONE 'UTC' AT TIME ZONE ${zone}), 'YYYY-MM-DD') AS day, SUM("amountMicros")::bigint AS total
      FROM withdrawals WHERE "userId" = ${user.id} AND status = 'PAID' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1`,
    ctx.db.$queryRaw<Array<{ day: string; total: number }>>`
      SELECT to_char(date_trunc(${unit}, "createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${zone}), 'YYYY-MM-DD') AS day, COUNT(*)::int AS total
      FROM conversions WHERE "userId" = ${user.id} AND status <> 'REJECTED' AND "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1`,
    ctx.db.$queryRaw<Array<{ category: string; total: bigint; count: number }>>`
      SELECT COALESCE(o."categoryCode", 'SPONSORED') AS category, SUM(r."userMicros" + r."bonusMicros")::bigint AS total, COUNT(*)::int AS count
      FROM rewards r LEFT JOIN offers o ON o.id = r."offerId"
      WHERE r."userId" = ${user.id} AND r.status = 'AVAILABLE' AND r."releasedAt" >= ${from} AND r."releasedAt" < ${to}
      GROUP BY 1 ORDER BY 2 DESC`,
    ctx.db.$queryRaw<Array<{ total: bigint | null }>>`
      SELECT SUM(CASE e.direction WHEN 'CREDIT' THEN e."amountMicros" ELSE -e."amountMicros" END)::bigint AS total
      FROM ledger_entries e JOIN ledger_accounts a ON a.id = e."accountId"
      WHERE a."userId" = ${user.id} AND a.kind = 'USER_AVAILABLE' AND e."createdAt" < ${from}`,
  ]);
  let balance = BigInt(opening[0]?.total ?? 0n);
  const points = period.buckets.map((day) => {
    const row = earnings.find((item) => item.day === day);
    balance += BigInt(row?.net ?? 0n);
    return {
      day,
      earnedMicros: BigInt(row?.earned ?? 0n),
      balanceMicros: balance,
      withdrawnMicros: BigInt(withdrawals.find((item) => item.day === day)?.total ?? 0n),
      missions: missions.find((item) => item.day === day)?.total ?? 0,
    };
  });
  return {
    period: publicPeriod(period),
    points,
    categories: categories.map((item) => ({ category: item.category, totalMicros: BigInt(item.total), count: item.count })),
    totals: { earnedMicros: points.reduce((sum, point) => sum + point.earnedMicros, 0n), missions: points.reduce((sum, point) => sum + point.missions, 0) },
  };
}

export const publicPeriod = (period: Period) => ({ from: period.from, to: period.to, step: period.step, zone: period.zone });

export async function userOverview(ctx: Context, user: User, staff: boolean, locale: Locale) {
  const [wallet, statuses, activity, notifications, recommended, upcoming] = await Promise.all([
    walletSummary(ctx, user.id),
    ctx.db.userOffer.groupBy({ by: ["status"], where: { userId: user.id }, _count: true }),
    recentActivity(ctx, user.id, 6),
    ctx.db.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, type: true, params: true, link: true, readAt: true, createdAt: true } }),
    listOffers(ctx, { user, staff }, { page: 1, perPage: 6, sort: "recommended" }, locale).catch(() => ({ items: [] })),
    upcomingRewards(ctx, user.id),
  ]);
  const count = (...names: string[]) => statuses.filter((item) => names.includes(item.status)).reduce((sum, item) => sum + item._count, 0);
  return {
    wallet,
    missions: { completed: count("COMPLETED"), inProgress: count("STARTED", "SUBMITTED", "PENDING"), rejected: count("REJECTED", "CANCELLED"), disputed: count("DISPUTED") },
    activity,
    notifications,
    recommended: recommended.items,
    upcoming,
  };
}

/**
 * Récompenses validées mais encore retenues, dans l'ordre où elles
 * deviendront disponibles. Le membre voit ainsi quand son solde va monter :
 * c'est la raison la plus concrète de revenir.
 */
export async function upcomingRewards(ctx: Context, userId: string, take = 4) {
  const rows = await ctx.db.reward.findMany({
    where: { userId, status: "PENDING" },
    orderBy: [{ availableAt: "asc" }, { id: "asc" }],
    take,
    select: { id: true, availableAt: true, userMicros: true, bonusMicros: true, conversion: { select: { offerTitle: true } } },
  });
  return rows.map((row) => ({ id: row.id, title: row.conversion.offerTitle, availableAt: row.availableAt, micros: row.userMicros + row.bonusMicros }));
}

/** Activité récente (CDC 5.4) : mission, partenaire, date, récompense, statut, référence. */
export async function recentActivity(ctx: Context, userId: string, take = 20) {
  const rows = await ctx.db.conversion.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take, include: { partner: { select: { name: true } }, reward: true, disputes: { where: { status: { in: ["OPEN", "UNDER_REVIEW"] } }, select: { id: true } } } });
  return rows.map((row) => ({
    id: row.id,
    title: row.offerTitle,
    partner: row.partner.name,
    reference: row.reference,
    createdAt: row.createdAt,
    rewardMicros: row.reward ? row.reward.userMicros + row.reward.bonusMicros : 0n,
    status: row.disputes.length ? "DISPUTED" : row.status === "APPROVED" ? "VALIDATED" : row.status === "REVERSED" ? "CANCELLED" : row.status,
    availableAt: row.reward?.status === "PENDING" ? row.reward.availableAt : null,
  }));
}

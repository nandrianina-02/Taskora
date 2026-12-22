import type { PeriodInput } from "@taskora/validation";
import type { Context } from "../platform/context.js";
import { treasuryPosition } from "../finance/treasury.js";
import { resolvePeriod } from "./period.js";
import { publicPeriod } from "./user.js";

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** Indicateurs du jour et files d'attente : ce qu'un administrateur regarde en premier (CDC 16.1). */
export async function adminOverview(ctx: Context, input: PeriodInput) {
  const now = ctx.now();
  const period = resolvePeriod(input, now, "UTC");
  const { from, to, step } = period;
  const span = to.getTime() - from.getTime();
  const before = new Date(from.getTime() - span);
  const range = { gte: from, lt: to };
  const [users, newUsers, previousUsers, active, conversions, previousConversions, money, previousMoney, queues, treasury, series, countries, partners, available] = await Promise.all([
    ctx.db.user.count({ where: { status: { not: "DELETED" } } }),
    ctx.db.user.count({ where: { createdAt: range } }),
    ctx.db.user.count({ where: { createdAt: { gte: before, lt: from } } }),
    ctx.db.user.count({ where: { clicks: { some: { createdAt: range } } } }),
    ctx.db.conversion.groupBy({ by: ["status"], where: { createdAt: range }, _count: true }),
    ctx.db.conversion.count({ where: { createdAt: { gte: before, lt: from }, status: { not: "REJECTED" } } }),
    moneyTotals(ctx, from, to),
    moneyTotals(ctx, before, from),
    workQueues(ctx),
    treasuryPosition(ctx),
    dailySeries(ctx, from, to, step),
    ctx.db.$queryRaw<Array<{ country: string; users: number; earned: bigint }>>`
      SELECT u.country, COUNT(DISTINCT u.id)::int AS users, COALESCE(SUM(r."userMicros"), 0)::bigint AS earned
      FROM users u LEFT JOIN rewards r ON r."userId" = u.id AND r.status = 'AVAILABLE'
      WHERE u.status <> 'DELETED' GROUP BY u.country ORDER BY users DESC LIMIT 12`,
    partnerReport(ctx, from, to),
    // Catalogue ouvert à tous à cet instant ; les offres personnalisées (CDC 7.3) n'existent que pour un membre.
    ctx.db.offer.count({ where: { status: "ACTIVE", personal: false } }),
  ]);
  const count = (...names: string[]) => conversions.filter((item) => names.includes(item.status)).reduce((sum, item) => sum + item._count, 0);
  return {
    period: publicPeriod(period),
    users: { total: users, new: newUsers, previousNew: previousUsers, active },
    conversions: { total: count("PENDING", "APPROVED", "REVERSED"), approved: count("APPROVED"), pending: count("PENDING"), rejected: count("REJECTED"), reversed: count("REVERSED"), previous: previousConversions },
    money,
    previousMoney,
    queues,
    treasury,
    series: period.buckets.map((day) => ({ day, ...(series.get(day) ?? { signups: 0, conversions: 0, grossMicros: 0n, userMicros: 0n, commissionMicros: 0n, withdrawnMicros: 0n }) })),
    countries: countries.map((row) => ({ ...row, earned: BigInt(row.earned) })),
    partners,
    catalog: { available },
  };
}

/** Montants de la période, annulations déduites : un revenu non confirmé n'est pas un revenu. */
async function moneyTotals(ctx: Context, from: Date, to: Date) {
  const [rewards, reversals, withdrawals, confirmed, settlements] = await Promise.all([
    ctx.db.reward.aggregate({ where: { createdAt: { gte: from, lt: to }, partner: { internal: false } }, _sum: { grossMicros: true, userMicros: true, commissionMicros: true, reserveMicros: true, bonusMicros: true } }),
    ctx.db.rewardReversal.aggregate({ where: { createdAt: { gte: from, lt: to } }, _sum: { grossMicros: true, amountMicros: true } }),
    ctx.db.withdrawal.aggregate({ where: { status: "PAID", paidAt: { gte: from, lt: to } }, _sum: { amountMicros: true, feeMicros: true }, _count: true }),
    ctx.db.reward.aggregate({ where: { releasedAt: { gte: from, lt: to }, status: "AVAILABLE", partner: { internal: false } }, _sum: { grossMicros: true, userMicros: true, commissionMicros: true } }),
    ctx.db.partnerSettlement.aggregate({ where: { receivedAt: { gte: from, lt: to } }, _sum: { receivedMicros: true } }),
  ]);
  return {
    announcedMicros: rewards._sum.grossMicros ?? 0n,
    confirmedMicros: confirmed._sum.grossMicros ?? 0n,
    receivedMicros: settlements._sum.receivedMicros ?? 0n,
    userMicros: confirmed._sum.userMicros ?? 0n,
    commissionMicros: confirmed._sum.commissionMicros ?? 0n,
    reversedMicros: reversals._sum.grossMicros ?? 0n,
    withdrawnMicros: withdrawals._sum.amountMicros ?? 0n,
    withdrawals: withdrawals._count,
    feesMicros: withdrawals._sum.feeMicros ?? 0n,
  };
}

export async function workQueues(ctx: Context) {
  const [withdrawals, approved, processing, unknown, review, submissions, disputes, tickets, fraud, webhooks, adjustments, contact, partners, verifications] = await Promise.all([
    ctx.db.withdrawal.aggregate({ where: { status: { in: ["REQUESTED", "IN_REVIEW"] } }, _count: true, _sum: { amountMicros: true } }),
    ctx.db.withdrawal.count({ where: { status: "APPROVED" } }),
    ctx.db.withdrawal.count({ where: { status: "PROCESSING" } }),
    ctx.db.paymentTransaction.count({ where: { status: "UNKNOWN" } }),
    ctx.db.reward.count({ where: { status: "UNDER_REVIEW" } }),
    ctx.db.manualSubmission.count({ where: { status: { in: ["SUBMITTED", "CONTESTED"] } } }),
    ctx.db.dispute.count({ where: { status: { in: ["OPEN", "UNDER_REVIEW"] } } }),
    ctx.db.supportTicket.count({ where: { status: { in: ["OPEN", "WAITING_AGENT"] } } }),
    ctx.db.fraudEvent.count({ where: { status: { in: ["OPEN", "REVIEWING"] } } }),
    ctx.db.webhookEvent.count({ where: { status: "FAILED" } }),
    ctx.db.financialAdjustment.count({ where: { status: "PENDING_APPROVAL" } }),
    ctx.db.contactMessage.count({ where: { handledAt: null } }),
    ctx.db.partner.count({ where: { status: "ACTIVE", connectionStatus: "FAILED" } }),
    ctx.db.userVerification.count({ where: { status: "PENDING", type: { in: ["IDENTITY", "ACCOUNT"] } } }),
  ]);
  return {
    withdrawals: withdrawals._count,
    withdrawalsMicros: withdrawals._sum.amountMicros ?? 0n,
    toPay: approved,
    processing,
    unknownPayments: unknown,
    rewardsInReview: review,
    submissions,
    disputes,
    tickets,
    fraud,
    failedWebhooks: webhooks,
    adjustments,
    contact,
    partnersDown: partners,
    verifications,
  };
}

async function dailySeries(ctx: Context, from: Date, to: Date, step: string) {
  const rows = await ctx.db.$queryRaw<Array<{ day: string; kind: string; n: number; a: bigint | null; b: bigint | null; c: bigint | null }>>`
    SELECT to_char(date_trunc(${step}, "createdAt"), 'YYYY-MM-DD') AS day, 'signups' AS kind, COUNT(*)::int AS n, 0::bigint AS a, 0::bigint AS b, 0::bigint AS c
      FROM users WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1
    UNION ALL
    SELECT to_char(date_trunc(${step}, r."createdAt"), 'YYYY-MM-DD'), 'rewards', COUNT(*)::int, SUM(r."grossMicros")::bigint, SUM(r."userMicros")::bigint, SUM(r."commissionMicros")::bigint
      FROM rewards r WHERE r.status NOT IN ('CANCELLED', 'REFUSED', 'REVERSED') AND r."createdAt" >= ${from} AND r."createdAt" < ${to} GROUP BY 1
    UNION ALL
    SELECT to_char(date_trunc(${step}, "paidAt"), 'YYYY-MM-DD'), 'withdrawals', COUNT(*)::int, SUM("amountMicros")::bigint, 0, 0
      FROM withdrawals WHERE status = 'PAID' AND "paidAt" >= ${from} AND "paidAt" < ${to} GROUP BY 1`;
  const days = new Map<string, { signups: number; conversions: number; grossMicros: bigint; userMicros: bigint; commissionMicros: bigint; withdrawnMicros: bigint }>();
  for (const row of rows) {
    const day = days.get(row.day) ?? { signups: 0, conversions: 0, grossMicros: 0n, userMicros: 0n, commissionMicros: 0n, withdrawnMicros: 0n };
    if (row.kind === "signups") day.signups = row.n;
    if (row.kind === "rewards") Object.assign(day, { conversions: row.n, grossMicros: BigInt(row.a ?? 0n), userMicros: BigInt(row.b ?? 0n), commissionMicros: BigInt(row.c ?? 0n) });
    if (row.kind === "withdrawals") day.withdrawnMicros = BigInt(row.a ?? 0n);
    days.set(row.day, day);
  }
  return days;
}

/** Comparaison des partenaires (CDC 24.4), erreurs et délais compris. */
export async function partnerReport(ctx: Context, from: Date, to: Date) {
  const [partners, clicks, conversions, errors, delays] = await Promise.all([
    ctx.db.partner.findMany({ where: { internal: false }, orderBy: { name: "asc" }, select: { id: true, slug: true, name: true, status: true, connectionStatus: true, lastSyncAt: true, _count: { select: { offers: { where: { status: "ACTIVE", personal: false } } } } } }),
    ctx.db.offerClick.groupBy({ by: ["partnerId"], where: { createdAt: { gte: from, lt: to } }, _count: true }),
    ctx.db.conversion.groupBy({ by: ["partnerId", "status"], where: { createdAt: { gte: from, lt: to } }, _count: true, _sum: { grossMicros: true } }),
    ctx.db.partnerSyncLog.groupBy({ by: ["partnerId", "status"], where: { startedAt: { gte: from, lt: to } }, _count: true }),
    ctx.db.$queryRaw<Array<{ partnerId: string; hours: number; commission: bigint; users: bigint }>>`
      SELECT c."partnerId", AVG(EXTRACT(EPOCH FROM (c."validatedAt" - c."createdAt")) / 3600)::float8 AS hours,
             COALESCE(SUM(r."commissionMicros"), 0)::bigint AS commission, COALESCE(SUM(r."userMicros"), 0)::bigint AS users
      FROM conversions c JOIN rewards r ON r."conversionId" = c.id
      WHERE c.status = 'APPROVED' AND c."createdAt" >= ${from} AND c."createdAt" < ${to} GROUP BY c."partnerId"`,
  ]);
  return partners.map((partner) => {
    const mine = conversions.filter((item) => item.partnerId === partner.id);
    const of = (status: string) => mine.find((item) => item.status === status);
    const total = mine.reduce((sum, item) => sum + item._count, 0);
    const started = clicks.find((item) => item.partnerId === partner.id)?._count ?? 0;
    const delay = delays.find((item) => item.partnerId === partner.id);
    const syncs = errors.filter((item) => item.partnerId === partner.id);
    return {
      id: partner.id,
      slug: partner.slug,
      name: partner.name,
      status: partner.status,
      connectionStatus: partner.connectionStatus,
      lastSyncAt: partner.lastSyncAt,
      offers: partner._count.offers,
      starts: started,
      conversions: total,
      approved: of("APPROVED")?._count ?? 0,
      rejected: of("REJECTED")?._count ?? 0,
      reversed: of("REVERSED")?._count ?? 0,
      revenueMicros: of("APPROVED")?._sum.grossMicros ?? 0n,
      pendingMicros: of("PENDING")?._sum.grossMicros ?? 0n,
      commissionMicros: BigInt(delay?.commission ?? 0n),
      userMicros: BigInt(delay?.users ?? 0n),
      conversionRate: ratio(total, started),
      validationHours: delay?.hours ?? null,
      syncErrors: syncs.filter((item) => item.status === "FAILED").reduce((sum, item) => sum + item._count, 0),
    };
  });
}

/** Parcours et fidélité des membres (CDC 24.1). */
export async function userReport(ctx: Context, from: Date, to: Date) {
  const [funnel, cohorts, countries] = await Promise.all([
    ctx.db.$queryRaw<Array<{ signups: number; verified: number; started: number; converted: number; withdrew: number; firstHours: number | null }>>`
      SELECT COUNT(*)::int AS signups,
             COUNT(*) FILTER (WHERE u."emailVerifiedAt" IS NOT NULL)::int AS verified,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM offer_clicks k WHERE k."userId" = u.id))::int AS started,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM conversions c WHERE c."userId" = u.id AND c.status = 'APPROVED'))::int AS converted,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM withdrawals w WHERE w."userId" = u.id AND w.status = 'PAID'))::int AS withdrew,
             AVG((SELECT EXTRACT(EPOCH FROM (MIN(k."createdAt") - u."createdAt")) / 3600 FROM offer_clicks k WHERE k."userId" = u.id))::float8 AS "firstHours"
      FROM users u WHERE u."createdAt" >= ${from} AND u."createdAt" < ${to}`,
    ctx.db.$queryRaw<Array<{ week: string; size: number; w1: number; w2: number; w4: number; w8: number }>>`
      SELECT to_char(date_trunc('week', u."createdAt"), 'YYYY-MM-DD') AS week, COUNT(*)::int AS size,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM offer_clicks k WHERE k."userId" = u.id AND k."createdAt" >= u."createdAt" + interval '7 days' AND k."createdAt" < u."createdAt" + interval '14 days'))::int AS w1,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM offer_clicks k WHERE k."userId" = u.id AND k."createdAt" >= u."createdAt" + interval '14 days' AND k."createdAt" < u."createdAt" + interval '21 days'))::int AS w2,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM offer_clicks k WHERE k."userId" = u.id AND k."createdAt" >= u."createdAt" + interval '28 days' AND k."createdAt" < u."createdAt" + interval '35 days'))::int AS w4,
             COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM offer_clicks k WHERE k."userId" = u.id AND k."createdAt" >= u."createdAt" + interval '56 days' AND k."createdAt" < u."createdAt" + interval '63 days'))::int AS w8
      FROM users u WHERE u."createdAt" >= ${new Date(to.getTime() - 84 * 86_400_000)} AND u."createdAt" < ${to} GROUP BY 1 ORDER BY 1`,
    ctx.db.user.groupBy({ by: ["country"], where: { createdAt: { gte: from, lt: to } }, _count: true, orderBy: { _count: { country: "desc" } }, take: 30 }),
  ]);
  return { funnel: funnel[0], cohorts, countries: countries.map((row) => ({ country: row.country, signups: row._count })) };
}

/** Missions (CDC 24.2) : affichages, démarrages, conversions, refus, revenu. */
export async function missionReport(ctx: Context, from: Date, to: Date) {
  const rows = await ctx.db.$queryRaw<Array<{ id: string; title: string; partner: string; category: string; impressions: number; starts: number; conversions: number; rejected: number; revenue: bigint }>>`
    SELECT o.id, o.title, p.name AS partner, o."categoryCode" AS category, o.impressions,
           (SELECT COUNT(*) FROM offer_clicks k WHERE k."offerId" = o.id AND k."createdAt" >= ${from} AND k."createdAt" < ${to})::int AS starts,
           COUNT(c.id) FILTER (WHERE c.status <> 'REJECTED')::int AS conversions,
           COUNT(c.id) FILTER (WHERE c.status = 'REJECTED')::int AS rejected,
           COALESCE(SUM(c."grossMicros") FILTER (WHERE c.status = 'APPROVED'), 0)::bigint AS revenue
    FROM offers o JOIN partners p ON p.id = o."partnerId"
    LEFT JOIN conversions c ON c."offerId" = o.id AND c."createdAt" >= ${from} AND c."createdAt" < ${to}
    GROUP BY o.id, p.name HAVING COUNT(c.id) > 0 OR o.starts > 0 ORDER BY revenue DESC, starts DESC LIMIT 200`;
  return rows.map((row) => ({ ...row, revenue: BigInt(row.revenue), successRate: ratio(row.conversions, row.starts) }));
}

/** Finances détaillées (CDC 16.6). */
export async function financeReport(ctx: Context, from: Date, to: Date) {
  const [countries, methods, money, treasury, referral, campaigns] = await Promise.all([
    ctx.db.$queryRaw<Array<{ country: string; gross: bigint; users: bigint; commission: bigint; withdrawn: bigint }>>`
      SELECT u.country,
             COALESCE(SUM(x.gross), 0)::bigint AS gross, COALESCE(SUM(x.users), 0)::bigint AS users, COALESCE(SUM(x.commission), 0)::bigint AS commission, COALESCE(SUM(x.withdrawn), 0)::bigint AS withdrawn
      FROM users u JOIN (
        SELECT r."userId", r."grossMicros" AS gross, r."userMicros" AS users, r."commissionMicros" AS commission, 0::bigint AS withdrawn
        FROM rewards r JOIN partners p ON p.id = r."partnerId" WHERE NOT p.internal AND r.status = 'AVAILABLE' AND r."releasedAt" >= ${from} AND r."releasedAt" < ${to}
        UNION ALL
        SELECT w."userId", 0, 0, 0, w."amountMicros" FROM withdrawals w WHERE w.status = 'PAID' AND w."paidAt" >= ${from} AND w."paidAt" < ${to}
      ) x ON x."userId" = u.id GROUP BY u.country ORDER BY gross DESC`,
    ctx.db.withdrawal.groupBy({ by: ["channelCode"], where: { status: "PAID", paidAt: { gte: from, lt: to } }, _count: true, _sum: { amountMicros: true, feeMicros: true } }),
    moneyTotals(ctx, from, to),
    treasuryPosition(ctx),
    ctx.db.referralReward.aggregate({ where: { createdAt: { gte: from, lt: to } }, _sum: { amountMicros: true } }),
    ctx.db.reward.aggregate({ where: { createdAt: { gte: from, lt: to }, status: { in: ["PENDING", "UNDER_REVIEW", "AVAILABLE"] } }, _sum: { bonusMicros: true } }),
  ]);
  return {
    money,
    treasury,
    referralMicros: referral._sum.amountMicros ?? 0n,
    campaignMicros: campaigns._sum.bonusMicros ?? 0n,
    countries: countries.map((row) => ({ country: row.country, grossMicros: BigInt(row.gross), userMicros: BigInt(row.users), commissionMicros: BigInt(row.commission), withdrawnMicros: BigInt(row.withdrawn) })),
    methods: methods.map((row) => ({ channel: row.channelCode, count: row._count, amountMicros: row._sum.amountMicros ?? 0n, feeMicros: row._sum.feeMicros ?? 0n })),
  };
}

/**
 * Chiffres du site public (CDC 3.1) : réels, et tus tant que la communauté est
 * trop petite pour qu'ils aient un sens. Aucun nombre n'est jamais arrondi à
 * la hausse ni complété.
 */
export async function publicStats(ctx: Context): Promise<{ members: number; missionsPaid: number; withdrawnMicros: bigint; since: string } | null> {
  const cached = await ctx.store.get<{ members: number; missionsPaid: number; withdrawnMicros: string; since: string } | { none: true }>("public-stats");
  if (cached) return "none" in cached ? null : { ...cached, withdrawnMicros: BigInt(cached.withdrawnMicros) };
  const minimum = await ctx.settings.get("platform.statsMinimum");
  const [members, missionsPaid, withdrawals, first] = await Promise.all([
    ctx.db.user.count({ where: { emailVerifiedAt: { not: null }, status: { in: ["ACTIVE", "LIMITED"] } } }),
    ctx.db.reward.count({ where: { status: "AVAILABLE" } }),
    ctx.db.withdrawal.aggregate({ where: { status: "PAID" }, _sum: { amountMicros: true } }),
    ctx.db.user.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
  ]);
  const withdrawnMicros = withdrawals._sum.amountMicros ?? 0n;
  if (members < minimum || missionsPaid === 0) {
    await ctx.store.set("public-stats", { none: true }, 600);
    return null;
  }
  const result = { members, missionsPaid, withdrawnMicros, since: (first?.createdAt ?? ctx.now()).toISOString() };
  await ctx.store.set("public-stats", { ...result, withdrawnMicros: withdrawnMicros.toString() }, 600);
  return result;
}

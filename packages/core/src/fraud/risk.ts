import type { RiskLevel } from "@taskora/database";
import { notify } from "../communication/notify.js";
import { audit, toJson, type Actor, type Context } from "../platform/context.js";
import { conflict, notFound } from "../platform/errors.js";
import { recordFraud, signalWeight } from "./signals.js";

/** Domaines jetables les plus courants. La liste se complète depuis l'administration. */
const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "temp-mail.org", "tempmail.com", "yopmail.com", "yopmail.fr", "trashmail.com",
  "getnada.com", "maildrop.cc", "sharklasers.com", "dispostable.com", "fakeinbox.com", "throwawaymail.com", "mohmal.com", "emailondeck.com",
  "mintemail.com", "moakt.com", "tempail.com", "burnermail.io", "jetable.org", "mytemp.email", "temp-mail.io", "minuteinbox.com",
]);

export const isDisposable = (email: string): boolean => DISPOSABLE.has(email.split("@")[1] ?? "");

type EntityType = "IP" | "EMAIL_DOMAIN" | "EMAIL" | "DEVICE" | "DESTINATION" | "COUNTRY";

export async function isBlocked(ctx: Context, candidates: Array<{ type: EntityType; value: string | undefined }>): Promise<{ type: string; reason: string } | null> {
  const list = candidates.filter((item): item is { type: EntityType; value: string } => Boolean(item.value));
  if (list.length === 0) return null;
  const found = await ctx.db.blockedEntity.findFirst({
    where: { AND: [{ OR: list.map(({ type, value }) => ({ type, value })) }, { OR: [{ expiresAt: null }, { expiresAt: { gt: ctx.now() } }] }] },
    select: { type: true, reason: true },
  });
  return found;
}

/**
 * Réputation d'une adresse IP, si un service est configuré. Un VPN n'est jamais
 * une preuve de fraude (CDC 12.2) : il ajoute cinq points sur cent.
 */
export async function ipReputation(ctx: Context, ip: string | undefined): Promise<{ vpn: boolean; country?: string }> {
  if (!ip || !ctx.config.IP_REPUTATION_URL) return { vpn: false };
  const key = `iprep:${ctx.cipher.fingerprint("ip", ip)}`;
  const cached = await ctx.store.get<{ vpn: boolean; country?: string }>(key);
  if (cached) return cached;
  try {
    const { data } = await ctx.http<Record<string, unknown>>(ctx.config.IP_REPUTATION_URL.replace("{ip}", encodeURIComponent(ip)).replace("{key}", ctx.config.IP_REPUTATION_KEY ?? ""), { timeoutMs: 2_500 });
    const flat = JSON.stringify(data).toLowerCase();
    const result = {
      vpn: /"(vpn|proxy|is_vpn|is_proxy|tor|is_tor|hosting)":\s*(true|"yes"|1)/.test(flat),
      country: /"(?:country_code|countrycode|country)":\s*"([a-z]{2})"/.exec(flat)?.[1]?.toUpperCase(),
    };
    await ctx.store.set(key, result, 6 * 3600);
    return result;
  } catch (error) {
    ctx.logger.warn({ err: error }, "Réputation IP indisponible");
    return { vpn: false };
  }
}

interface Factor {
  type: string;
  score: number;
  detail: Record<string, unknown>;
}

/** Recalcule le score d'un compte à partir de tous les signaux (CDC 12.1 à 12.4). */
export async function assessUser(ctx: Context, userId: string, trigger: string): Promise<{ score: number; level: RiskLevel }> {
  const account = await ctx.db.user.findUnique({ where: { id: userId }, include: { devices: true, withdrawalMethods: { where: { archivedAt: null } } } });
  if (!account || account.status === "DELETED") return { score: 0, level: "LOW" };
  const now = ctx.now();
  const since = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const factors: Factor[] = [];
  const add = (type: string, detail: Record<string, unknown>, score = signalWeight(type).score) => factors.push({ type, score, detail });
  const others = { userId: { not: userId }, user: { status: { not: "DELETED" as const } } };

  const deviceHashes = account.devices.map((device) => device.deviceHash);
  if (deviceHashes.length) {
    const shared = await ctx.db.userDevice.findMany({ where: { ...others, deviceHash: { in: deviceHashes } }, distinct: ["userId"], select: { userId: true } });
    if (shared.length + 1 > (await ctx.settings.get("fraud.accountsPerDevice"))) add("SHARED_DEVICE", { accounts: shared.map((item) => item.userId) });
  }
  const ips = [...new Set(account.devices.map((device) => device.lastIpHash).filter((ip): ip is string => Boolean(ip)))];
  if (ips.length) {
    const shared = await ctx.db.userDevice.findMany({ where: { ...others, lastIpHash: { in: ips }, lastSeenAt: { gte: since(30) } }, distinct: ["userId"], select: { userId: true } });
    if (shared.length + 1 > (await ctx.settings.get("fraud.accountsPerIp"))) add("SHARED_IP", { accounts: shared.length });
  }
  const destinations = account.withdrawalMethods.map((method) => method.destinationHash);
  if (destinations.length) {
    const shared = await ctx.db.withdrawalMethod.findMany({ where: { ...others, destinationHash: { in: destinations } }, distinct: ["userId"], select: { userId: true } });
    if (shared.length) add("SHARED_DESTINATION", { accounts: shared.map((item) => item.userId) });
  }

  const [clicks, conversions, confirmed, open] = await Promise.all([
    ctx.db.offerClick.findMany({ where: { userId, createdAt: { gte: since(30) } }, select: { country: true, vpn: true } }),
    ctx.db.conversion.groupBy({ by: ["status"], where: { userId, createdAt: { gte: since(90) } }, _count: true }),
    ctx.db.fraudEvent.count({ where: { userId, status: "CONFIRMED" } }),
    ctx.db.fraudEvent.findMany({ where: { userId, status: { in: ["OPEN", "REVIEWING"] }, conversionId: { not: null }, createdAt: { gte: since(60) } }, select: { score: true } }),
  ]);
  const countries = new Set(clicks.map((click) => click.country).filter(Boolean));
  if (countries.size > 2) add("COUNTRY_HOPPING", { countries: [...countries] });
  if (clicks.some((click) => click.vpn)) add("VPN", { clicks: clicks.filter((click) => click.vpn).length });
  if (clicks.length > 400) add("AUTOMATION", { clicks: clicks.length });

  const tally = Object.fromEntries(conversions.map((row) => [row.status, row._count])) as Record<string, number>;
  const total = Object.values(tally).reduce((sum, value) => sum + value, 0);
  const refused = (tally.REJECTED ?? 0) + (tally.REVERSED ?? 0);
  if (total >= 8 && refused / total > 0.4) add("HIGH_REJECTION", { refused, total }, refused / total > 0.6 ? 30 : 20);
  if (isDisposable(account.email)) add("DISPOSABLE_EMAIL", {});
  if (confirmed > 0) add("CONFIRMED_FRAUD", { events: confirmed }, Math.min(40 + (confirmed - 1) * 15, 70));
  if (open.length) add("OPEN_ALERTS", { events: open.length }, Math.min(open.reduce((sum, item) => sum + item.score, 0), 25));
  const blocked = await isBlocked(ctx, [
    { type: "EMAIL", value: account.email },
    { type: "EMAIL_DOMAIN", value: account.email.split("@")[1] },
    ...deviceHashes.map((value) => ({ type: "DEVICE" as const, value })),
    ...destinations.map((value) => ({ type: "DESTINATION" as const, value })),
  ]);
  if (blocked) add("BLOCKED_ENTITY", blocked);

  const score = Math.min(factors.reduce((sum, factor) => sum + factor.score, 0), 100);
  const [review, block] = await Promise.all([ctx.settings.get("fraud.reviewScore"), ctx.settings.get("fraud.blockScore")]);
  const level: RiskLevel = score >= block ? "CRITICAL" : score >= review ? "HIGH" : score >= review / 2 ? "MEDIUM" : "LOW";

  const changed = score !== account.riskScore || level !== account.riskLevel;
  if (changed || trigger === "manual") {
    await ctx.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { riskScore: score, riskLevel: level } });
      await tx.riskAssessment.create({ data: { userId, score, level, trigger, factors: toJson(factors) } });
      for (const factor of factors.filter((item) => ["SHARED_DEVICE", "SHARED_DESTINATION", "BLOCKED_ENTITY", "AUTOMATION", "HIGH_REJECTION", "COUNTRY_HOPPING"].includes(item.type))) {
        await recordFraud(tx, { userId, type: factor.type, dedupeKey: `${factor.type}:${userId}:${now.toISOString().slice(0, 7)}`, details: factor.detail });
      }
      // Limitation réversible, jamais un bannissement : la suite est humaine (CDC 32).
      if (level === "CRITICAL" && account.status === "ACTIVE") {
        await tx.user.update({ where: { id: userId }, data: { status: "LIMITED", statusReason: "Vérification de sécurité en cours" } });
        await audit(tx, { action: "user.limit", entity: "user", entityId: userId, before: { status: "ACTIVE" }, after: { status: "LIMITED" }, reason: `Score ${score} (${trigger})` });
      }
    });
    if (level === "CRITICAL" && account.status === "ACTIVE") {
      await notify(ctx, { userId, type: "VERIFICATION_REQUIRED", params: {}, link: "/app/settings/verification", dedupeKey: `limited:${userId}:${now.toISOString().slice(0, 10)}` });
    }
  }
  return { score, level };
}

/** Passage nocturne sur les comptes récemment actifs. */
export async function assessActiveUsers(ctx: Context): Promise<{ assessed: number; critical: number }> {
  const active = await ctx.db.user.findMany({
    where: { status: { in: ["ACTIVE", "LIMITED"] }, OR: [{ lastLoginAt: { gte: new Date(ctx.now().getTime() - 2 * 86_400_000) } }, { riskLevel: { in: ["HIGH", "CRITICAL"] } }] },
    select: { id: true },
    take: 5_000,
  });
  let critical = 0;
  for (const { id } of active) if ((await assessUser(ctx, id, "nightly")).level === "CRITICAL") critical += 1;
  return { assessed: active.length, critical };
}

export async function decideFraudEvent(ctx: Context, id: string, input: { status: "REVIEWING" | "CONFIRMED" | "DISMISSED"; resolution?: string }, actor: Actor): Promise<void> {
  const event = await ctx.db.fraudEvent.findUnique({ where: { id } });
  if (!event) throw notFound("Alerte");
  if (event.status === "CONFIRMED" || event.status === "DISMISSED") throw conflict("ALERT_CLOSED", "Cette alerte est déjà close");
  if (input.status !== "REVIEWING" && !input.resolution) throw conflict("REASON_REQUIRED", "Un motif est nécessaire pour clore une alerte");
  await ctx.db.$transaction(async (tx) => {
    await tx.fraudEvent.update({
      where: { id },
      data: { status: input.status, handledBy: actor.id, handledAt: ctx.now(), resolution: input.resolution },
    });
    await audit(tx, { actorId: actor.id, action: "fraud.decide", entity: "fraud_event", entityId: id, before: { status: event.status }, after: { status: input.status }, reason: input.resolution, origin: actor });
  });
  await assessUser(ctx, event.userId, "decision");
}

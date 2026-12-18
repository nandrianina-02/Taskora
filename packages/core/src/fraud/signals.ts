import type { AnyDatabase, DatabaseTx, Offer, OfferClick, Prisma, RiskLevel, User } from "@taskora/database";
import type { NormalizedEvent } from "@taskora/partner-engine";
import { parseUsd } from "@taskora/shared";
import { toJson, type Context } from "../platform/context.js";

/** Poids et gravité de chaque signal. Aucun ne suffit seul à bloquer un compte. */
const SIGNALS: Record<string, { level: RiskLevel; score: number }> = {
  CLICK_MISMATCH: { level: "HIGH", score: 35 },
  NO_CLICK: { level: "MEDIUM", score: 15 },
  TOO_FAST: { level: "MEDIUM", score: 20 },
  COUNTRY_MISMATCH: { level: "MEDIUM", score: 20 },
  REPEATED: { level: "HIGH", score: 30 },
  DAILY_VOLUME: { level: "HIGH", score: 25 },
  HIGH_VALUE: { level: "LOW", score: 5 },
  RISKY_USER: { level: "HIGH", score: 10 },
  SHARED_DEVICE: { level: "HIGH", score: 35 },
  SHARED_IP: { level: "LOW", score: 10 },
  SHARED_DESTINATION: { level: "CRITICAL", score: 45 },
  VPN: { level: "LOW", score: 5 },
  COUNTRY_HOPPING: { level: "MEDIUM", score: 15 },
  HIGH_REJECTION: { level: "MEDIUM", score: 20 },
  DISPOSABLE_EMAIL: { level: "MEDIUM", score: 15 },
  BLOCKED_ENTITY: { level: "CRITICAL", score: 60 },
  SELF_REFERRAL: { level: "HIGH", score: 30 },
  AUTOMATION: { level: "HIGH", score: 30 },
};

/** Signaux qui retiennent la récompense jusqu'à une décision humaine (CDC 12.4). */
export const NEEDS_REVIEW: ReadonlySet<string> = new Set(["CLICK_MISMATCH", "NO_CLICK", "TOO_FAST", "COUNTRY_MISMATCH", "REPEATED", "DAILY_VOLUME", "HIGH_VALUE", "RISKY_USER"]);

export const signalWeight = (type: string): { level: RiskLevel; score: number } => SIGNALS[type] ?? { level: "LOW", score: 5 };

export async function recordFraud(
  tx: AnyDatabase,
  input: { userId: string; type: string; dedupeKey: string; details: Prisma.InputJsonValue | Record<string, unknown>; conversionId?: string; withdrawalId?: string },
): Promise<void> {
  const { level, score } = signalWeight(input.type);
  await tx.fraudEvent.createMany({
    data: [{ userId: input.userId, type: input.type, level, score, dedupeKey: input.dedupeKey, details: toJson(input.details), conversionId: input.conversionId, withdrawalId: input.withdrawalId }],
    skipDuplicates: true,
  });
}

/** Contrôles effectués à la réception d'une conversion (CDC 12.3). */
export async function conversionSignals(
  ctx: Context,
  tx: DatabaseTx,
  input: { account: User; click: OfferClick | null; offer: Offer | null; event: NormalizedEvent },
): Promise<string[]> {
  const { account, click, offer, event } = input;
  const flags: string[] = [];
  const now = ctx.now();

  // Un mur d'offres regroupe des missions de durées inconnues : seule une offre
  // précise, dotée d'une durée annoncée, permet de juger la vitesse.
  if (click && offer?.estimatedMinutes && click.offerId === offer.id && offer.externalId !== "wall") {
    const minimum = offer.estimatedMinutes * (await ctx.settings.get("fraud.minSecondsPerMinute"));
    const elapsed = ((event.occurredAt ?? now).getTime() - click.createdAt.getTime()) / 1000;
    if (elapsed < minimum) flags.push("TOO_FAST");
  }
  const seen = event.country ?? click?.country;
  if (seen && seen !== account.country) flags.push("COUNTRY_MISMATCH");
  if (click?.vpn) flags.push("VPN");

  if (offer && !offer.repeatable && event.kind === "COMPLETE") {
    const before = await tx.conversion.count({ where: { userId: account.id, offerId: offer.id, type: "COMPLETE", status: { in: ["PENDING", "APPROVED"] } } });
    if (before > 0) flags.push("REPEATED");
  }
  const today = await tx.conversion.count({ where: { userId: account.id, createdAt: { gte: new Date(now.getTime() - 86_400_000) } } });
  if (today >= (await ctx.settings.get("fraud.dailyConversions"))) flags.push("DAILY_VOLUME");
  if (event.grossMicros > parseUsd(await ctx.settings.get("rewards.maxSingle"))) flags.push("HIGH_VALUE");
  if (account.riskLevel === "HIGH" || account.riskLevel === "CRITICAL" || account.status === "LIMITED") flags.push("RISKY_USER");
  return flags;
}

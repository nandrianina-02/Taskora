import type { ExchangeRate } from "@taskora/database";
import { alertTeam } from "../communication/notify.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { DomainError } from "../platform/errors.js";

const MAX_AGE_MS = 72 * 3_600_000;
const MANUAL_HOLD_MS = 7 * 86_400_000;
/** Jetons indexés sur le dollar : parité comptable, l'écart éventuel est dans les frais. */
const PEGGED = new Set(["USD", "USDT", "USDC"]);

export interface Rate {
  id: string | null;
  rate: string;
  source: string;
  fetchedAt: Date;
}

/** Dernier taux connu. Un taux périmé bloque les retraits plutôt que de léser quelqu'un. */
export async function currentRate(ctx: Context, quote: string): Promise<Rate> {
  if (PEGGED.has(quote)) return { id: null, rate: "1", source: "parité", fetchedAt: ctx.now() };
  const row = await ctx.db.exchangeRate.findFirst({ where: { quote }, orderBy: { fetchedAt: "desc" } });
  if (!row) throw new DomainError("RATE_MISSING", `Aucun taux de change pour ${quote}`, 503);
  const limit = row.manual ? MANUAL_HOLD_MS : MAX_AGE_MS;
  if (ctx.now().getTime() - row.fetchedAt.getTime() > limit) throw new DomainError("RATE_STALE", `Le taux ${quote} est trop ancien`, 503);
  return { id: row.id, rate: row.rate.toFixed(), source: row.source, fetchedAt: row.fetchedAt };
}

export async function latestRates(ctx: Context): Promise<ExchangeRate[]> {
  return ctx.db.exchangeRate.findMany({ distinct: ["quote"], orderBy: [{ quote: "asc" }, { fetchedAt: "desc" }] });
}

/**
 * Relève les taux des devises utiles. Chaque relevé est une nouvelle ligne : les
 * retraits passés gardent le taux qui leur a été appliqué (CDC 17.3).
 */
export async function refreshRates(ctx: Context): Promise<{ updated: string[]; rejected: string[] }> {
  const [countries, channels, latest] = await Promise.all([ctx.db.country.findMany({ where: { enabled: true }, select: { currency: true } }), ctx.db.payoutChannel.findMany({ select: { currency: true } }), latestRates(ctx)]);
  const wanted = new Set([...countries, ...channels].map((item) => item.currency).filter((currency) => !PEGGED.has(currency)));
  const { data } = await ctx.http<{ result?: string; rates?: Record<string, number> }>(ctx.config.FX_URL, { retries: 3 });
  if (!data?.rates || typeof data.rates !== "object") throw new Error("Réponse de change illisible");
  const source = new URL(ctx.config.FX_URL).hostname;
  const updated: string[] = [];
  const rejected: string[] = [];
  for (const quote of wanted) {
    const value = data.rates[quote];
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) continue;
    const previous = latest.find((rate) => rate.quote === quote);
    const now = ctx.now();
    // Un taux saisi à la main prime pendant sept jours sur le relevé automatique.
    if (previous?.manual && now.getTime() - previous.fetchedAt.getTime() < MANUAL_HOLD_MS) continue;
    if (previous && Math.abs(value / Number(previous.rate) - 1) > 0.2) {
      rejected.push(quote);
      continue;
    }
    await ctx.db.exchangeRate.create({ data: { quote, rate: value.toFixed(8), source, fetchedAt: now } });
    updated.push(quote);
  }
  if (rejected.length) await alertTeam(ctx, "Taux de change suspects", `Variation de plus de 20 % refusée pour : ${rejected.join(", ")}. Vérifiez puis saisissez le taux à la main.`);
  return { updated, rejected };
}

export async function setManualRate(ctx: Context, input: { quote: string; rate: string; reason: string }, actor: Actor): Promise<void> {
  if (Number(input.rate) <= 0) throw new DomainError("INVALID_RATE", "Un taux est strictement positif", 422);
  const previous = await ctx.db.exchangeRate.findFirst({ where: { quote: input.quote }, orderBy: { fetchedAt: "desc" } });
  await ctx.db.$transaction(async (tx) => {
    await tx.exchangeRate.create({ data: { quote: input.quote, rate: input.rate, source: "saisie manuelle", manual: true, createdBy: actor.id, fetchedAt: ctx.now() } });
    await audit(tx, { actorId: actor.id, action: "rate.set", entity: "exchange_rate", entityId: input.quote, before: { rate: previous?.rate.toFixed() }, after: { rate: input.rate }, reason: input.reason, origin: actor });
  });
}

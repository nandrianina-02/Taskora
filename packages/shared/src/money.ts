/**
 * Tous les montants circulent en micro-dollars, dans des entiers (bigint côté
 * serveur, chaîne décimale en JSON). Un sondage peut rapporter 0,0325 USD : un
 * centime entier ne suffirait pas, et un nombre flottant finirait par perdre
 * de l'argent au fil des additions.
 */
export const MICROS_PER_USD = 1_000_000n;
export const BPS = 10_000n;

const DECIMAL = /^-?\d+(\.\d+)?$/;

/** Lit « 1.25 » et renvoie 1250000n. Refuse plus de six décimales. */
export function parseUsd(value: string | number): bigint {
  const text = typeof value === "number" ? numberToDecimal(value) : value.trim();
  if (!DECIMAL.test(text)) throw new RangeError(`Montant illisible : ${value}`);
  const negative = text.startsWith("-");
  const [whole = "0", fraction = ""] = text.replace("-", "").split(".");
  if (fraction.length > 6 && /[1-9]/.test(fraction.slice(6))) {
    throw new RangeError(`Montant trop précis : ${value}`);
  }
  const micros = BigInt(whole) * MICROS_PER_USD + BigInt(fraction.slice(0, 6).padEnd(6, "0"));
  return negative ? -micros : micros;
}

/**
 * Variante tolérante pour les montants reçus d'un partenaire : au-delà de six
 * décimales, on tronque vers zéro, donc jamais en faveur d'un crédit inventé.
 */
export function parsePartnerUsd(value: string | number): bigint {
  const text = typeof value === "number" ? numberToDecimal(value) : value.trim();
  if (!DECIMAL.test(text)) throw new RangeError(`Montant illisible : ${value}`);
  const [whole = "0", fraction = ""] = text.split(".");
  return parseUsd(fraction ? `${whole}.${fraction.slice(0, 6)}` : whole);
}

function numberToDecimal(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError("Montant non fini");
  // toFixed évite la notation scientifique (1e-7) que le format décimal refuse.
  const fixed = value.toFixed(10);
  return fixed.replace(/\.?0+$/, "") || "0";
}

/** Forme décimale exacte, sans zéro superflu au-delà de deux décimales. */
export function microsToDecimal(micros: bigint | string): string {
  const value = BigInt(micros);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / MICROS_PER_USD;
  const fraction = (abs % MICROS_PER_USD).toString().padStart(6, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Part en points de base, arrondie vers zéro. */
export function applyBps(micros: bigint, bps: number): bigint {
  return (micros * BigInt(bps)) / BPS;
}

export function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

export function maxBig(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

const RATE_SCALE = 10_000_000_000n;

function parseScaled(value: string, decimals: number): bigint {
  if (!DECIMAL.test(value)) throw new RangeError(`Taux illisible : ${value}`);
  const [whole = "0", fraction = ""] = value.split(".");
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.slice(0, decimals).padEnd(decimals, "0"));
}

/** Nombre de décimales réellement versables dans chaque devise. */
const CURRENCY_DECIMALS: Record<string, number> = {
  MGA: 0, XOF: 0, XAF: 0, JPY: 0, KMF: 0, RWF: 0, UGX: 0, USDT: 2, USDC: 2, BTC: 8,
};

export function currencyDecimals(currency: string): number {
  return CURRENCY_DECIMALS[currency] ?? 2;
}

/**
 * Convertit des micro-dollars vers une devise de versement. L'arrondi se fait
 * vers le bas à l'unité versable : on n'envoie jamais plus que ce qui a été
 * débité.
 */
export function convertFromUsd(micros: bigint, rate: string, currency: string): string {
  if (micros < 0n) throw new RangeError("Un versement ne peut pas être négatif");
  const decimals = currencyDecimals(currency);
  const scaledRate = parseScaled(rate, 10);
  const unit = 10n ** BigInt(decimals);
  const minor = (micros * scaledRate * unit) / (MICROS_PER_USD * RATE_SCALE);
  const whole = minor / unit;
  if (decimals === 0) return whole.toString();
  return `${whole}.${(minor % unit).toString().padStart(decimals, "0")}`;
}

/** Retire une marge de change (en points de base) à un taux décimal. */
export function rateWithMargin(rate: string, marginBps: number): string {
  const scaled = (parseScaled(rate, 10) * (BPS - BigInt(marginBps))) / BPS;
  const whole = scaled / RATE_SCALE;
  const fraction = (scaled % RATE_SCALE).toString().padStart(10, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** Affichage localisé. Les fractions de centime restent visibles si elles existent. */
export function formatUsd(micros: bigint | string | number, locale = "fr", options: { sign?: boolean } = {}): string {
  const value = BigInt(micros);
  const decimal = microsToDecimal(value);
  const fractionDigits = Math.min(Math.max(decimal.split(".")[1]?.length ?? 2, 2), 4);
  return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", {
    style: "currency",
    currency: "USD",
    currencyDisplay: locale === "fr" ? "code" : "symbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: fractionDigits,
    signDisplay: options.sign ? "exceptZero" : "auto",
  }).format(Number(value) / 1_000_000);
}

export function formatCurrency(amount: string | number, currency: string, locale = "fr"): string {
  const decimals = currencyDecimals(currency);
  const tag = locale === "fr" ? "fr-FR" : "en-US";
  const number = new Intl.NumberFormat(tag, {
    minimumFractionDigits: decimals === 8 ? 2 : decimals,
    maximumFractionDigits: decimals,
  }).format(Number(amount));
  return locale === "fr" ? `${number} ${currency}` : `${currency} ${number}`;
}

import { formatUsd } from "@taskora/shared";

/** Montant en micro-dollars (chaîne venue de l'API) affiché en dollars. */
export function usd(micros: string | number | bigint | null | undefined, locale: string, options: { sign?: boolean } = {}): string {
  if (micros === null || micros === undefined || micros === "") return "—";
  return formatUsd(BigInt(micros), locale, options);
}

const tag = (locale: string) => (locale === "fr" ? "fr-FR" : "en-US");

export function date(value: string | Date | null | undefined, locale: string, style: "short" | "long" | "time" | "day" = "short"): string {
  if (!value) return "—";
  const at = typeof value === "string" ? new Date(value) : value;
  const options: Intl.DateTimeFormatOptions =
    style === "day"
      ? { day: "numeric", month: "short", year: "numeric" }
      : style === "long"
        ? { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }
        : style === "time"
          ? { hour: "2-digit", minute: "2-digit" }
          : { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" };
  return new Intl.DateTimeFormat(tag(locale), options).format(at);
}

export function relative(value: string | Date | null | undefined, locale: string, now = Date.now()): string {
  if (!value) return "—";
  const at = (typeof value === "string" ? new Date(value) : value).getTime();
  const seconds = Math.round((at - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  const format = new Intl.RelativeTimeFormat(tag(locale), { numeric: "auto" });
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  return format.format(0, "minute");
}

export function number(value: number | string | null | undefined, locale: string, digits = 0): string {
  if (value === null || value === undefined || value === "") return "—";
  return new Intl.NumberFormat(tag(locale), { maximumFractionDigits: digits }).format(Number(value));
}

export function percent(bps: number, locale: string): string {
  return new Intl.NumberFormat(tag(locale), { style: "percent", maximumFractionDigits: 2 }).format(bps / 10_000);
}

export function countryLabel(code: string | null | undefined, locale: string): string {
  if (!code) return "—";
  try {
    return new Intl.DisplayNames([tag(locale)], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Valeur d'un réglage public en texte : seules les chaînes et les nombres s'affichent, jamais un objet. */
export function settingText(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

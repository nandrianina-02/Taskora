import type { PeriodInput } from "@taskora/validation";

export type Step = "hour" | "day" | "week" | "month";

export interface Period {
  from: Date;
  to: Date;
  zone: string;
  step: Exclude<Step, "hour">;
  /** Un libellé par intervalle, y compris ceux sans activité : un trou se voit. */
  buckets: string[];
}

const DAY = 86_400_000;

function localDay(date: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Instant UTC où commence un jour civil dans un fuseau donné. */
export function startOfDay(day: string, zone: string): Date {
  const guess = new Date(`${day}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(guess);
  const of = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const shown = Date.UTC(of("year"), of("month") - 1, of("day"), of("hour"), of("minute"));
  return new Date(guess.getTime() - (shown - guess.getTime()));
}

const addDays = (day: string, count: number) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);

export function resolvePeriod(input: PeriodInput, now: Date, timezone = "UTC"): Period {
  const zone = validZone(timezone);
  const today = localDay(now, zone);
  let first: string;
  let last = today;
  if (input.range === "custom") {
    first = input.from!;
    last = input.to! > today ? today : input.to!;
    // Deux ans au plus : une période plus longue passe par les rapports mensuels.
    if (Date.parse(last) - Date.parse(first) > 731 * DAY) first = addDays(last, -731);
    if (first > last) first = last;
  } else {
    const length = { today: 1, "7d": 7, "30d": 30, "90d": 90, "365d": 365 }[input.range];
    first = addDays(today, 1 - length);
  }
  const days = Math.round((Date.parse(last) - Date.parse(first)) / DAY) + 1;
  const step = days > 180 ? "month" : days > 62 ? "week" : "day";
  const buckets: string[] = [];
  let cursor = first;
  if (step === "week") {
    const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
    cursor = addDays(first, -weekday);
  }
  if (step === "month") cursor = `${first.slice(0, 7)}-01`;
  while (cursor <= last) {
    buckets.push(cursor);
    cursor = step === "day" ? addDays(cursor, 1) : step === "week" ? addDays(cursor, 7) : nextMonth(cursor);
  }
  return { from: startOfDay(first, zone), to: startOfDay(addDays(last, 1), zone), zone, step, buckets };
}

function nextMonth(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

function validZone(zone: string): string {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return "UTC";
  }
}

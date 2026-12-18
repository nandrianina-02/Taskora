"use client";

import { cn } from "@taskora/ui";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Series } from "@/lib/api-types";
import { usd } from "@/lib/format";

const PLOT = 200;
const AXIS = 28;
const LEFT = 56;

const tag = (locale: string) => (locale === "fr" ? "fr-FR" : "en-US");

/** Libellé d'un intervalle : jour, semaine (premier jour) ou mois, selon le pas choisi par l'API. */
function bucketLabel(day: string, step: Series["period"]["step"], locale: string, long = false): string {
  const at = new Date(`${day}T00:00:00Z`);
  const options: Intl.DateTimeFormatOptions =
    step === "month" ? { month: long ? "long" : "short", year: "numeric", timeZone: "UTC" } : { day: "numeric", month: long ? "long" : "short", timeZone: "UTC", ...(long ? { year: "numeric" } : {}) };
  return new Intl.DateTimeFormat(tag(locale), options).format(at);
}

/** Graduations rondes : 1, 2 ou 5 fois une puissance de dix. */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((value) => value >= raw) ?? raw;
  const ticks: number[] = [];
  for (let value = 0; value <= max + step * 0.001; value += step) ticks.push(Number(value.toFixed(6)));
  if (ticks[ticks.length - 1] < max) ticks.push(Number((ticks[ticks.length - 1] + step).toFixed(6)));
  return ticks;
}

function compactUsd(value: number, locale: string): string {
  return new Intl.NumberFormat(tag(locale), { style: "currency", currency: "USD", notation: value >= 10_000 ? "compact" : "standard", maximumFractionDigits: value >= 100 ? 0 : 2 }).format(value);
}

/**
 * Gains par intervalle, en colonnes : une seule série, une seule couleur
 * (l'accent), pas de légende — le titre dit ce qui est tracé. Les valeurs
 * restent lisibles sans survol dans le tableau qui suit le graphique.
 */
export function EarningsChart({ series, stale }: { series: Series; stale?: boolean }) {
  const t = useTranslations("member.dashboard.chart");
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const points = series.points;
  const values = useMemo(() => points.map((point) => Number(point.earnedMicros) / 1_000_000), [points]);
  const ticks = niceTicks(Math.max(...values, 0));
  const top = ticks[ticks.length - 1] || 1;
  const plotWidth = width - LEFT - 8;
  const band = plotWidth / Math.max(points.length, 1);
  // Colonnes plafonnées à 24 px : l'espace restant de la bande reste de l'air.
  const bar = Math.max(2, Math.min(24, band - 2));
  const y = (value: number) => PLOT - (value / top) * PLOT;
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(plotWidth / 72))));

  const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (!points.length) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const delta = event.key === "ArrowRight" ? 1 : -1;
      setActive((current) => Math.min(points.length - 1, Math.max(0, (current ?? (delta > 0 ? -1 : points.length)) + delta)));
    }
    if (event.key === "Escape") setActive(null);
  };

  const current = active !== null ? points[active] : undefined;
  const tipLeft = active !== null ? Math.min(Math.max(LEFT + band * active + band / 2, 90), width - 90) : 0;

  return (
    <div ref={box} className={cn("relative transition-opacity duration-200", stale && "opacity-50")}>
      <svg
        width={width}
        height={PLOT + AXIS + 8}
        role="img"
        aria-label={t("title")}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
        className="block outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <g transform="translate(0,8)">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={LEFT} x2={width - 8} y1={y(tick)} y2={y(tick)} stroke="var(--line)" strokeWidth={1} shapeRendering="crispEdges" />
              <text x={LEFT - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="tabular fill-muted text-[11px]">
                {compactUsd(tick, locale)}
              </text>
            </g>
          ))}
          {points.map((point, index) => {
            const value = values[index];
            const height = value > 0 ? Math.max(2, PLOT - y(value)) : 0;
            const x = LEFT + band * index + (band - bar) / 2;
            const radius = Math.min(4, bar / 2, height);
            const path =
              height > 0
                ? `M${x},${PLOT} L${x},${PLOT - height + radius} Q${x},${PLOT - height} ${x + radius},${PLOT - height} L${x + bar - radius},${PLOT - height} Q${x + bar},${PLOT - height} ${x + bar},${PLOT - height + radius} L${x + bar},${PLOT} Z`
                : "";
            return (
              <g key={point.day}>
                {path ? <path d={path} fill="var(--accent)" opacity={active === null || active === index ? 1 : 0.55} /> : null}
                {/* Zone de survol : toute la hauteur de la bande, bien plus large que la colonne. */}
                <rect x={LEFT + band * index} y={0} width={band} height={PLOT} fill="transparent" onPointerEnter={() => setActive(index)} onPointerMove={() => setActive(index)} />
                {index % labelEvery === 0 ? (
                  <text x={LEFT + band * index + band / 2} y={PLOT + 18} textAnchor="middle" className="fill-muted text-[11px]">
                    {bucketLabel(point.day, series.period.step, locale)}
                  </text>
                ) : null}
              </g>
            );
          })}
          <line x1={LEFT} x2={width - 8} y1={PLOT} y2={PLOT} stroke="var(--line-strong)" strokeWidth={1} shapeRendering="crispEdges" />
        </g>
      </svg>
      {current ? (
        <div role="status" className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 border border-line bg-canvas px-3 py-2 text-xs shadow-sm" style={{ left: tipLeft }}>
          <p className="tabular text-sm font-semibold text-ink">{usd(current.earnedMicros, locale)}</p>
          <p className="text-muted">{bucketLabel(current.day, series.period.step, locale, true)}</p>
          <p className="text-muted">
            {t("missions")} : <span className="tabular text-ink-2">{current.missions}</span>
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Les mêmes chiffres en tableau : rien n'est réservé au survol. */
export function EarningsTable({ series }: { series: Series }) {
  const t = useTranslations("member.dashboard.chart");
  const locale = useLocale();
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer text-accent hover:underline">{t("table")}</summary>
      <div className="mt-3 max-h-72 overflow-y-auto border-y border-line">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-canvas text-xs text-muted">
            <tr>
              <th className="py-2 font-medium">{t("day")}</th>
              <th className="py-2 text-right font-medium">{t("earned")}</th>
              <th className="py-2 text-right font-medium">{t("missions")}</th>
            </tr>
          </thead>
          <tbody>
            {series.points.map((point) => (
              <tr key={point.day} className="border-t border-line">
                <td className="py-1.5 text-ink-2">{bucketLabel(point.day, series.period.step, locale, true)}</td>
                <td className="tabular py-1.5 text-right text-ink">{usd(point.earnedMicros, locale)}</td>
                <td className="tabular py-1.5 text-right text-ink-2">{point.missions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Répartition par type de mission : barres horizontales d'une seule couleur, valeur au bout. */
export function CategoryBars({ categories }: { categories: Series["categories"] }) {
  const t = useTranslations("categories");
  const tMember = useTranslations("member.missions");
  const locale = useLocale();
  const max = Math.max(...categories.map((item) => Number(item.totalMicros)), 1);
  const sorted = [...categories].sort((a, b) => Number(b.totalMicros) - Number(a.totalMicros));
  return (
    <ul className="flex flex-col">
      {sorted.map((item) => {
        const key = item.category as Parameters<typeof t>[0];
        const share = Number(item.totalMicros) / max;
        return (
          <li key={item.category} className="border-b border-line py-3">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-ink">{t.has(key) ? t(key) : item.category}</span>
              <span className="tabular font-medium text-ink">{usd(item.totalMicros, locale)}</span>
            </div>
            <div className="mt-2 flex items-center gap-3">
              <div className="h-2 flex-1">
                <div className="h-2 rounded-r-[4px] bg-accent" style={{ width: `${Math.max(share * 100, item.totalMicros === "0" ? 0 : 1)}%` }} />
              </div>
              <span className="tabular w-16 text-right text-xs text-muted">{tMember("count", { count: item.count })}</span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

"use client";

import { cn } from "@taskora/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { date } from "@/lib/format";

/*
 * Graphiques dessinés à la main en SVG. Une seule série par graphique, dans
 * la couleur d'accent : deux mesures d'échelles différentes vont dans deux
 * graphiques côte à côte, jamais sur deux axes. Les textes restent en HTML,
 * nets à toute taille, et dans les encres du texte, jamais dans la couleur
 * de la série.
 */

/** Graduations rondes : 0, 250, 500… plutôt que 0, 233, 466. */
function niceScale(max: number): { top: number; ticks: number[] } {
  if (!Number.isFinite(max) || max <= 0) return { top: 1, ticks: [0, 1] };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough) ?? 10 * power;
  const top = step * Math.ceil(max / step);
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(value);
  return { top, ticks };
}

export interface Point {
  day: string;
  value: number;
}

/**
 * Évolution d'une mesure dans le temps : aire légère, trait de 2 px, réticule
 * qui se cale sur le jour le plus proche. Le clavier parcourt les jours comme
 * le pointeur, et un tableau donne toutes les valeurs sans survol.
 */
export function TrendChart({ title, points, format, axis, height = 160 }: { title: string; points: Point[]; format: (value: number) => string; axis?: (value: number) => string; height?: number }) {
  const t = useTranslations("admin.charts");
  const locale = useLocale();
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const { top, ticks } = niceScale(Math.max(0, ...points.map((point) => point.value)));
  const count = points.length;
  const x = (index: number) => (count <= 1 ? 50 : (index / (count - 1)) * 100);
  const y = (value: number) => 100 - (value / top) * 100;
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(3)},${y(point.value).toFixed(3)}`).join(" ");
  const area = count ? `${line} L${x(count - 1).toFixed(3)},100 L${x(0).toFixed(3)},100 Z` : "";
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const current = active === null ? null : points[active];

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    if (!count) return;
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setActive(count <= 1 ? 0 : Math.round(ratio * (count - 1)));
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!count) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const step = event.key === "ArrowRight" ? 1 : -1;
      setActive((value) => Math.min(count - 1, Math.max(0, (value ?? count - 1) + step)));
    }
    if (event.key === "Escape") setActive(null);
  };

  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-ink">{title}</span>
        <span className="tabular text-sm text-muted">{format(total)}</span>
      </figcaption>
      <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div className="relative w-12" style={{ height }} aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} className="tabular absolute right-0 -translate-y-1/2 text-[11px] text-muted" style={{ top: `${y(tick)}%` }}>
              {(axis ?? format)(tick)}
            </span>
          ))}
        </div>
        <div
          className="relative touch-none outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          style={{ height }}
          tabIndex={0}
          role="img"
          aria-label={t("trendLabel", { title, total: format(total) })}
          aria-describedby={`${id}-table`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((value) => value ?? (count ? count - 1 : null))}
          onBlur={() => setActive(null)}
          onKeyDown={keys}
        >
          {ticks.map((tick) => (
            <div key={tick} className="absolute inset-x-0 border-t border-line" style={{ top: `${y(tick)}%` }} />
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
            {count > 1 ? (
              <>
                <path d={area} className="fill-accent/10" />
                <path d={line} className="fill-none stroke-accent" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </>
            ) : null}
          </svg>
          {current && active !== null ? (
            <>
              <div className="pointer-events-none absolute inset-y-0 border-l border-ink-2/40" style={{ left: `${x(active)}%` }} />
              <span
                className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-canvas"
                style={{ left: `${x(active)}%`, top: `${y(current.value)}%` }}
              />
              <div
                className={cn("animate-fade pointer-events-none absolute top-0 z-10 min-w-28 rounded-md border border-line bg-canvas px-2.5 py-1.5", x(active) > 60 ? "-translate-x-[calc(100%+10px)]" : "translate-x-[10px]")}
                style={{ left: `${x(active)}%` }}
              >
                <p className="tabular text-sm font-semibold text-ink">{format(current.value)}</p>
                <p className="text-xs text-muted">{date(current.day, locale, "day")}</p>
              </div>
            </>
          ) : null}
          {count === 1 && points[0] ? (
            <span className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-canvas" style={{ left: "50%", top: `${y(points[0].value)}%` }} />
          ) : null}
        </div>
        <div />
        <div className="mt-1.5 flex justify-between text-[11px] text-muted" aria-hidden="true">
          <span>{points[0] ? date(points[0].day, locale, "day") : ""}</span>
          <span>{count > 1 ? date(points[count - 1]?.day, locale, "day") : ""}</span>
        </div>
      </div>
      <DataTableView id={`${id}-table`} summary={t("showData")} headers={[t("day"), title]} rows={points.map((point) => [date(point.day, locale, "day"), format(point.value)])} />
    </figure>
  );
}

/** Tableau des valeurs d'un graphique, replié : il remplace le survol pour qui ne s'en sert pas. */
function DataTableView({ id, summary, headers, rows }: { id: string; summary: string; headers: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <details id={id} className="mt-3 text-sm">
      <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">{summary}</summary>
      <div className="mt-2 max-h-64 overflow-auto border-t border-line">
        <table className="w-full text-left">
          <thead>
            <tr>
              {headers.map((header, index) => (
                <th key={index} className={cn("border-b border-line py-1.5 text-xs font-medium text-muted", index > 0 && "text-right")}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, column) => (
                  <td key={column} className={cn("tabular border-b border-line py-1.5 text-[13px] text-ink-2", column > 0 && "text-right")}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/**
 * Liste de barres : un nom, une barre, un chiffre par ligne, barres alignées.
 * Sert aux classements (pays, moyens de retrait) et aux entonnoirs. Chaque
 * chiffre est écrit : le survol n'ajoute que la précision.
 */
export function BarList({ rows, className }: { rows: { key: string; label: ReactNode; value: number; display: ReactNode; detail?: string }[]; className?: string }) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul className={cn("flex flex-col", className)}>
      {rows.map((row) => {
        const width = max > 0 ? Math.max(row.value > 0 ? 1 : 0, (row.value / max) * 100) : 0;
        return (
          <li key={row.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2.5 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]" title={row.detail}>
            <span className="truncate text-sm text-ink-2">{row.label}</span>
            <span className="h-2.5" aria-hidden="true">
              {width > 0 ? <span className="block h-full rounded-r-[4px] bg-accent transition-[width] duration-300" style={{ width: `${width}%` }} /> : null}
            </span>
            <span className="tabular text-right text-sm text-ink">{row.display}</span>
          </li>
        );
      })}
    </ul>
  );
}

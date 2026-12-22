"use client";

import { cn } from "@taskora/ui";
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { CategoryArt } from "@/components/art";
import { CountUp } from "@/components/count-up";
import { usd } from "@/lib/format";

/**
 * Démonstration du bandeau d'accueil : trois missions passent tour à tour
 * de « À faire » à « En cours » puis « Validée », et le portefeuille monte
 * d'autant. Le visiteur peut aussi cliquer une mission pour la valider.
 * Montants fictifs, dits comme tels dans la légende. La boucle s'arrête
 * quand l'onglet est caché ou la démo hors écran ; sans animation, l'écran
 * reste fixe et seul le clic fait avancer.
 */
const ROWS = [
  { key: "survey", code: "SURVEY", minutes: 8, reward: 750_000 },
  { key: "app", code: "APP_GAME", minutes: 15, reward: 1_500_000 },
  { key: "task", code: "MICROTASK", minutes: 3, reward: 200_000 },
] as const;
const START = 2_550_000;
const THRESHOLD = 5_000_000;
type Status = "todo" | "progress" | "done";

export function HeroDemo() {
  const t = useTranslations("site.home.preview");
  const locale = useLocale();
  const [status, setStatus] = useState<Status[]>(["todo", "todo", "todo"]);
  const [toast, setToast] = useState<{ id: number; reward: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const visible = useRef(true);
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  const balance = START + ROWS.reduce((sum, row, index) => sum + (status[index] === "done" ? row.reward : 0), 0);

  const validate = useCallback((index: number) => {
    setStatus((previous) => previous.map((value, i) => (i === index ? "done" : value)));
    setToast({ id: Date.now(), reward: ROWS[index].reward });
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = Boolean(entry?.isIntersecting);
    });
    if (root.current) observer.observe(root.current);
    // Un pas toutes les 1,6 s : démarrer une mission, puis la valider, puis la suivante.
    const timer = window.setInterval(() => {
      if (!visible.current || document.hidden) return;
      const previous = statusRef.current;
      const running = previous.indexOf("progress");
      if (running >= 0) {
        setStatus(previous.map((value, i) => (i === running ? "done" : value)));
        setToast({ id: Date.now(), reward: ROWS[running].reward });
        return;
      }
      const next = previous.indexOf("todo");
      setStatus(next >= 0 ? previous.map((value, i) => (i === next ? "progress" : value)) : ["todo", "todo", "todo"]);
    }, 1600);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 1400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const share = Math.min(balance / THRESHOLD, 1);
  return (
    <figure ref={root} className="animate-rise stagger-2 relative">
      <div className="relative rounded-xl border border-night-2 bg-night-card p-5 shadow-2xl shadow-black/30 sm:p-6">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-sm text-night-muted">{t("wallet")}</p>
          <p className="text-xs text-night-muted">{t("threshold", { amount: usd(THRESHOLD, locale) })}</p>
        </div>
        <CountUp micros={balance} locale={locale} className="tabular mt-1.5 block font-display text-4xl font-bold tracking-tight text-night-ink" />
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-night-2" role="img" aria-label={t("progress", { percent: Math.round(share * 100) })}>
          <div className="h-full rounded-full bg-gain transition-[width] duration-400 ease-out" style={{ width: `${share * 100}%` }} />
        </div>

        <ul className="mt-6 space-y-2.5">
          {ROWS.map((row, index) => {
            const state = status[index];
            return (
              <li key={row.key}>
                <button
                  type="button"
                  onClick={() => validate(index)}
                  disabled={state === "done"}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg border p-2.5 text-left transition-[border-color,background-color,transform] duration-200 enabled:hover:-translate-y-px enabled:hover:border-night-muted/50 enabled:active:translate-y-0",
                    state === "progress" ? "border-accent/60 bg-night-2/60" : "border-night-2 bg-night/40",
                  )}
                >
                  <CategoryArt code={row.code} square className="size-12 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-night-ink">{t(`rows.${row.key}.title`)}</span>
                    <span className="block text-xs text-night-muted">{t("meta", { category: t(`rows.${row.key}.category`), minutes: row.minutes })}</span>
                    {state === "progress" ? (
                      <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-night-2">
                        <span className="animate-fill block h-full w-full bg-accent" style={{ animationDuration: "1400ms", animationDelay: "0ms" }} />
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="tabular text-sm font-semibold text-highlight">{usd(row.reward, locale, { sign: true })}</span>
                    {state === "done" ? (
                      <span className="animate-celebrate inline-flex items-center gap-1 rounded-full bg-gain/15 px-2 py-0.5 text-[11px] font-medium text-gain">
                        <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                        {t("status.done")}
                      </span>
                    ) : (
                      <span className="text-[11px] text-night-muted">{t(state === "progress" ? "status.progress" : "status.todo")}</span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {toast ? (
        <div key={toast.id} role="status" className="animate-celebrate absolute -top-4 right-4 flex items-center gap-2 rounded-full border border-gain/30 bg-night-card px-3.5 py-2 text-sm font-medium text-night-ink shadow-lg shadow-black/30">
          <span className="flex size-5 items-center justify-center rounded-full bg-gain text-night">
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
          </span>
          {t("toast", { amount: usd(toast.reward, locale) })}
        </div>
      ) : null}
      <figcaption className="relative mt-3 text-xs text-night-muted">{t("caption")}</figcaption>
    </figure>
  );
}

import { cn } from "@taskora/ui";
import type { ReactNode } from "react";

/** En-tête d'écran : titre, phrase d'explication, actions à droite. */
export function PageHeader({ title, description, actions, back }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <div className="animate-rise mb-8 flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back ? <div className="mb-3">{back}</div> : null}
        <h1 className="text-2xl font-bold leading-tight text-ink sm:text-[1.75rem]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Bloc titré à l'intérieur d'un écran. */
export function Block({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("animate-rise stagger-1", className)}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title ? <h2 className="font-sans text-[17px] font-semibold tracking-normal text-ink">{title}</h2> : null}
            {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Liste de propriétés : libellé à gauche, valeur à droite, séparées par des filets. */
export function Details({ rows, className }: { rows: { label: ReactNode; value: ReactNode; hidden?: boolean }[]; className?: string }) {
  return (
    <dl className={cn("border-t border-line", className)}>
      {rows
        .filter((row) => !row.hidden)
        .map((row, index) => (
          <div key={index} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)] sm:gap-4">
            <dt className="text-sm text-muted">{row.label}</dt>
            <dd className="min-w-0 break-words text-sm text-ink">{row.value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** Chiffre clé : libellé, valeur, précision. Pas d'encadré coloré. */
export function Metric({ label, value, hint, tone }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: "gain" | "default" }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className={cn("tabular mt-1 truncate font-display text-2xl font-bold tracking-tight", tone === "gain" ? "text-gain" : "text-ink")}>{value}</dd>
      {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Metrics({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn("animate-rise grid grid-cols-2 gap-x-6 gap-y-6 border-y border-line py-5 sm:grid-cols-3 lg:grid-cols-5", className)}>{children}</dl>;
}

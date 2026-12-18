import { cn } from "./cn";

/**
 * Chargeur de marque : les trois filets du logo, qui évoquent la répartition
 * d'un dollar (part du membre, marge, réserve), se remplissent tour à tour.
 */
export function Loader({ label, className }: { label: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cn("flex flex-col items-start gap-3", className)}>
      <div className="taskora-loader flex w-14 flex-col gap-[5px]" aria-hidden="true">
        <span className="block h-[5px] w-full rounded-full bg-accent" />
        <span className="block h-[5px] w-[62%] rounded-full bg-ink" />
        <span className="block h-[5px] w-[38%] rounded-full bg-violet" />
      </div>
      <span className="text-sm text-muted">{label}</span>
    </div>
  );
}

/** Indicateur compact pour un bouton occupé. */
export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("size-4 animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

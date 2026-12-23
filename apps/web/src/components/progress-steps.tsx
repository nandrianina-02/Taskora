"use client";

import { cn } from "@taskora/ui";
import { Check, X } from "lucide-react";
import { useCelebrateOnce } from "@/lib/celebrate";

/**
 * Suivi d'un parcours en étapes (retrait, mission). La ligne se remplit
 * jusqu'à l'étape atteinte ; l'étape finale, quand elle vient d'être
 * atteinte (`celebrate` : clé de l'évènement et sa date), est saluée une
 * seule fois d'un anneau vert. Un parcours interrompu s'arrête en rouge à l'étape où il
 * a échoué, sans laisser croire qu'il continue.
 */
export function ProgressSteps({ steps, current, failed = false, label, className, celebrate }: { steps: string[]; current: number; failed?: boolean; label: string; className?: string; celebrate?: { key: string; at?: string | Date | null } }) {
  const last = steps.length - 1;
  const complete = !failed && current >= last;
  const fresh = useCelebrateOnce(complete && celebrate ? celebrate.key : null, celebrate?.at);
  const reach = Math.max(0, Math.min(current, last));
  return (
    <div className={cn("animate-rise", className)}>
      <p className="sr-only">{label}</p>
      <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {/* Rail de fond, puis la part parcourue qui se remplit une fois. */}
        <span aria-hidden="true" className="absolute left-[calc(100%/var(--n)/2)] right-[calc(100%/var(--n)/2)] top-3.5 h-0.5 bg-line" style={{ ["--n" as string]: steps.length }}>
          <span
            className={cn("animate-fill absolute inset-y-0 left-0 block", failed ? "bg-danger" : complete ? "bg-gain" : "bg-accent")}
            style={{ width: `${(reach / last) * 100}%` }}
          />
        </span>
        {steps.map((step, index) => {
          const done = index < reach || complete;
          const here = index === reach && !complete;
          return (
            <li key={step} className="relative flex flex-col items-center gap-2 text-center" aria-current={here ? "step" : undefined}>
              <span
                className={cn(
                  "relative z-10 flex size-7 items-center justify-center rounded-full border-2 bg-canvas text-xs font-semibold",
                  done && (complete ? "border-gain bg-gain text-canvas" : "border-accent bg-accent text-canvas"),
                  here && (failed ? "border-danger bg-danger text-canvas" : "border-accent text-accent"),
                  !done && !here && "border-line-strong text-muted",
                  fresh && index === last && "animate-celebrate",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : here && failed ? <X className="size-3.5" strokeWidth={3} aria-hidden="true" /> : index + 1}
              </span>
              <span className={cn("px-1 text-xs leading-tight", done || here ? "font-medium text-ink" : "text-muted", here && failed && "text-danger")}>{step}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

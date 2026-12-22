import type { ReactNode } from "react";
import { cn } from "@taskora/ui";
import { EmptyArt } from "@/components/art";

/**
 * Catalogue vide : un seul état, illustré, avec une action utile, au lieu
 * d'un « aucune mission » par catégorie. Les textes viennent de l'appelant.
 */
export function MissionsEmpty({ title, body, action, className }: { title: string; body?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("animate-fade flex flex-col items-center rounded-lg border border-dashed border-line-strong bg-surface/60 px-6 py-10 text-center sm:flex-row sm:gap-8 sm:py-8 sm:text-left", className)}>
      <EmptyArt className="h-28 w-40 shrink-0" />
      <div className="mt-4 sm:mt-0">
        <p className="text-[17px] font-semibold text-ink">{title}</p>
        {body ? <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{body}</p> : null}
        {action ? <div className="mt-4">{action}</div> : null}
      </div>
    </div>
  );
}

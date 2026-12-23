import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

/**
 * Carte : surface posée sur le fond de page, bordure fine et ombre discrète.
 * `interactive` pour une carte cliquable dans son ensemble : la bordure se
 * renforce et la carte monte d'un pixel, assez pour signaler le survol sans
 * attirer l'œil quand on ne la vise pas.
 */
export function Card({
  className,
  interactive,
  ...props
}: ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      // Repère pour les blocs qui portent leurs propres filets (état vide) : dans une carte, ils feraient double trait.
      data-card=""
      className={cn(
        "rounded-lg border border-line bg-card shadow-card",
        interactive &&
          "select-none transition-[border-color,transform,box-shadow] duration-(--motion-control) hover:-translate-y-px hover:border-line-strong hover:shadow-card-hover focus-within:border-line-strong",
        className,
      )}
      {...props}
    />
  );
}

/** En-tête de carte : titre à gauche, action à droite, filet dessous. */
export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3 border-b border-line px-5 py-4",
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">
          {title}
        </h2>
        {description ? (
          <p className="mt-0.5 text-[13px] text-muted">{description}</p>
        ) : null}
      </div>
      {action ? (
        <div className="flex shrink-0 items-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

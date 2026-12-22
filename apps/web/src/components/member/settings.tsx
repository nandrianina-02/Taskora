import { cn } from "@taskora/ui";
import type { ReactNode } from "react";

/**
 * Rubrique de paramètres : intitulé et explication à gauche, réglage à droite,
 * séparées par un filet. Une page de réglages se parcourt de haut en bas sans
 * empiler de cartes.
 */
export function SettingsSection({
  title,
  description,
  children,
  className,
  index = 0,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  index?: number;
}) {
  const delay = [
    "",
    "stagger-1",
    "stagger-2",
    "stagger-3",
    "stagger-4",
    "stagger-5",
    "stagger-6",
  ][Math.min(index, 6)];
  return (
    <section
      className={cn(
        "animate-rise grid gap-6 border-b border-line py-8 first:pt-0 xl:grid-cols-[220px_minmax(0,1fr)] xl:gap-10",
        delay,
        className,
      )}
    >
      <div>
        <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">
          {title}
        </h2>
        {description ? (
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      <div className="min-w-0 max-w-xl">{children}</div>
    </section>
  );
}

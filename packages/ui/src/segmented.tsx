"use client";

import { useRef, type ReactNode } from "react";
import { cn } from "./cn";
import { useActiveIndicator } from "./indicator";

/**
 * Sélecteur segmenté : quelques valeurs exclusives côte à côte (période d'un
 * graphique, vue d'une liste). Au-delà de cinq options, une liste déroulante
 * se lit mieux. La pastille du choix glisse d'une option à l'autre : on voit
 * ce qui a changé sans chercher.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  useActiveIndicator({ container, indicator, active: value, mode: "pill" });
  return (
    <div
      ref={container}
      role="group"
      aria-label={label}
      className={cn(
        "group/segmented relative inline-flex max-w-full overflow-x-auto rounded-md border border-line bg-surface p-0.5",
        className,
      )}
    >
      <span
        ref={indicator}
        aria-hidden="true"
        className="pointer-events-none absolute left-0 top-0 rounded-[5px] bg-card opacity-0 shadow-card transition-transform duration-(--motion-control) ease-(--ease-out-soft)"
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative h-8 shrink-0 whitespace-nowrap rounded-[5px] px-3 text-[13px] transition-colors duration-(--motion-control)",
              active
                ? // Pastille propre tant que l'indicateur n'est pas placé (premier affichage, sans JavaScript).
                  "bg-card font-medium text-ink shadow-card group-data-[indicator=ready]/segmented:bg-transparent group-data-[indicator=ready]/segmented:shadow-none"
                : "text-muted hover:text-ink",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

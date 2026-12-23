"use client";

import { cn, stagger, useActiveIndicator } from "@taskora/ui";
import { useRef, useState, type ReactNode } from "react";

export type ExplorerCard = { id: string; category: string; node: ReactNode };
export type ExplorerOption = { code: string; label: string; icon: ReactNode };

/**
 * Missions mises en avant de l'accueil, filtrables par type. Les cartes sont
 * rendues côté serveur ; ce composant ne fait que choisir lesquelles montrer.
 * Seuls les types présents parmi ces missions sont proposés : un filtre ne
 * mène jamais à une grille vide. La pastille glisse vers le type choisi et
 * les cartes reviennent en fondu, pour qu'on voie ce qui a changé.
 */
export function MissionExplorer({ cards, options, label, allLabel }: { cards: ExplorerCard[]; options: ExplorerOption[]; label: string; allLabel: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  useActiveIndicator({ container: bar, indicator, active: selected, mode: "pill" });
  const present = options.filter((option) => cards.some((card) => card.category === option.code));
  const shown = selected ? cards.filter((card) => card.category === selected) : cards;
  const chip = (active: boolean) =>
    cn(
      "relative flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm transition-[color,border-color] duration-(--motion-control)",
      active
        ? // Fond propre tant que la pastille n'est pas placée (premier affichage).
          "border-transparent bg-ink font-medium text-canvas group-data-[indicator=ready]/filter:bg-transparent"
        : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
    );

  return (
    <div>
      {present.length > 1 ? (
        <div ref={bar} role="group" aria-label={label} className="group/filter relative -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          <span ref={indicator} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 rounded-full bg-ink opacity-0 transition-transform duration-(--motion-control) ease-(--ease-out-soft)" />
          <button type="button" aria-pressed={selected === null} onClick={() => setSelected(null)} className={chip(selected === null)}>
            {allLabel}
            <span className="tabular text-xs opacity-70">{cards.length}</span>
          </button>
          {present.map((option) => (
            <button key={option.code} type="button" aria-pressed={selected === option.code} onClick={() => setSelected(option.code)} className={chip(selected === option.code)}>
              <span className="[&_svg]:size-4" aria-hidden="true">
                {option.icon}
              </span>
              {option.label}
              <span className="tabular text-xs opacity-70">{cards.filter((card) => card.category === option.code).length}</span>
            </button>
          ))}
        </div>
      ) : null}
      {/* Clé sur le filtre : les cartes retenues sont remontées et rejouent leur entrée. */}
      <ul key={selected ?? "all"} className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", present.length > 1 && "mt-6")}>
        {shown.map((card, index) => (
          <li key={card.id} className={`animate-rise ${stagger(Math.min(index + 1, 6))}`}>
            {card.node}
          </li>
        ))}
      </ul>
    </div>
  );
}

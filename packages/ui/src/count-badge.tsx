"use client";

import { useState } from "react";
import { cn } from "./cn";

/**
 * Compteur de non-lus (cloche, menu). Il réagit aux changements réels pendant
 * la visite, pas au chargement :
 * - quand le nombre augmente, le chiffre se pose en grossissant à peine ;
 * - quand il retombe à zéro, la pastille s'efface au lieu de disparaître d'un
 *   coup, en gardant le dernier nombre le temps du fondu.
 *
 * `count` vaut null tant que la valeur n'est pas connue : passer de rien à
 * 40 au chargement n'est pas une nouvelle, rien ne s'anime.
 */
export function CountBadge({ count, max = 99, dot = false, className }: { count: number | null; max?: number; dot?: boolean; className?: string }) {
  const [seen, setSeen] = useState(count);
  const [last, setLast] = useState(count);
  const [bumps, setBumps] = useState(0);
  // Ajustement pendant le rendu, motif recommandé par React pour suivre une valeur précédente.
  if (count !== seen) {
    if (seen !== null && count !== null && count > seen) setBumps((value) => value + 1);
    if (count) setLast(count);
    setSeen(count);
  }
  if (!count && !last) return null;
  const shown = count || last || 0;
  return (
    <span
      aria-hidden={count ? undefined : true}
      className={cn(
        "inline-block transition-[transform,opacity] duration-(--motion-control) ease-(--ease-out-soft)",
        count ? "scale-100 opacity-100" : "scale-50 opacity-0",
        className,
      )}
    >
      <span key={bumps} className={cn("block", bumps > 0 && "animate-bump")}>
        {dot ? null : shown > max ? `${max}+` : shown}
      </span>
    </span>
  );
}

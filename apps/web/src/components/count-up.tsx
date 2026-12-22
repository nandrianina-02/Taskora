"use client";

import { useEffect, useRef, useState } from "react";
import { usd } from "@/lib/format";

/**
 * Montant qui défile de sa valeur précédente à la nouvelle, en 400 ms.
 * Le rendu serveur et le premier affichage montrent déjà le vrai montant :
 * seule une variation ultérieure (ou `from`) déclenche le défilement. Avec la
 * réduction des animations demandée, la valeur change d'un coup.
 */
export function CountUp({ micros, locale, from, sign, className }: { micros: number | string | bigint; locale: string; from?: number; sign?: boolean; className?: string }) {
  const target = Number(micros);
  const [value, setValue] = useState(from ?? target);
  const current = useRef(from ?? target);

  useEffect(() => {
    const start = current.current;
    if (start === target) return;
    // Animation réduite : même chemin, durée nulle, la valeur finale arrive à l'image suivante.
    const duration = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 400;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = duration ? Math.min((now - began) / duration, 1) : 1;
      const eased = 1 - (1 - progress) ** 3;
      const next = Math.round(start + (target - start) * eased);
      current.current = next;
      setValue(next);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  // Les lecteurs d'écran n'entendent que la valeur finale, pas chaque étape.
  return (
    <span className={className}>
      <span aria-hidden="true">{usd(value, locale, { sign })}</span>
      <span className="sr-only">{usd(target, locale, { sign })}</span>
    </span>
  );
}

"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** Vrai une fois dans le navigateur : évite d'afficher au serveur ce qu'il ne peut pas connaître (thème choisi, stockage local). */
export function useMounted(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/** Lecture d'une clé du stockage local, abonnée aux changements d'un autre onglet. */
export function useStoredValue(key: string, serverValue: string | null = null): string | null {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("storage", onChange);
      window.addEventListener(`taskora:${key}`, onChange);
      return () => {
        window.removeEventListener("storage", onChange);
        window.removeEventListener(`taskora:${key}`, onChange);
      };
    },
    () => window.localStorage.getItem(key),
    () => serverValue,
  );
}

export function storeValue(key: string, value: string): void {
  window.localStorage.setItem(key, value);
  window.dispatchEvent(new Event(`taskora:${key}`));
}

// Horloge partagée, relue chaque minute : les écrans comparent des échéances
// (« utilisable à partir de ») sans appeler Date.now pendant le rendu.
let clock = 0;
const ticking = new Set<() => void>();
let timer: number | undefined;

function subscribeClock(onChange: () => void): () => void {
  ticking.add(onChange);
  if (ticking.size === 1) {
    clock = Date.now();
    timer = window.setInterval(() => {
      clock = Date.now();
      for (const listener of ticking) listener();
    }, 60_000);
  }
  return () => {
    ticking.delete(onChange);
    if (!ticking.size) window.clearInterval(timer);
  };
}

/** Heure courante en millisecondes, 0 tant que la page n'est pas affichée dans le navigateur. */
export function useNow(): number {
  return useSyncExternalStore(
    subscribeClock,
    () => clock,
    () => 0,
  );
}

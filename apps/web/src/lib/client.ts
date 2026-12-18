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

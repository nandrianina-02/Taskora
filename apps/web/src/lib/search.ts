"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

/**
 * Filtres et pagination portés par l'adresse : un écran filtré se partage,
 * se recharge et revient en arrière sans perdre l'état.
 */
export function useSearch() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = useCallback((key: string, fallback = "") => params.get(key) ?? fallback, [params]);
  const set = useCallback(
    (changes: Record<string, string | number | null | undefined>, options: { keepPage?: boolean } = {}) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === undefined || value === "") next.delete(key);
        else next.set(key, String(value));
      }
      if (!options.keepPage && !("page" in changes)) next.delete("page");
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );
  return { params, get, set, page: Math.max(1, Number(params.get("page") ?? 1) || 1) };
}

/** Chaîne de requête de l'API à partir des paramètres de l'adresse, en ne gardant que les clés connues. */
export function apiQuery(params: URLSearchParams, keys: string[], extra: Record<string, string | number> = {}): string {
  const out = new URLSearchParams();
  for (const key of keys) {
    const value = params.get(key);
    if (value) out.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) out.set(key, String(value));
  const text = out.toString();
  return text ? `?${text}` : "";
}

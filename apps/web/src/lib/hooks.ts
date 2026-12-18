"use client";

import { toast } from "@taskora/ui";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { api, toApiError, type ApiError } from "./api";

interface Entry {
  data?: unknown;
  error?: ApiError;
}

// Cache de page : revenir sur un écran affiche aussitôt la dernière réponse,
// puis la remplace par une réponse fraîche.
const cache = new Map<string, Entry>();
const listeners = new Set<(prefix: string) => void>();

/** Demande le rechargement de toutes les lectures dont l'adresse commence par ce préfixe. */
export function invalidate(prefix = ""): void {
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
  for (const listener of listeners) listener(prefix);
}

export function useApi<T>(path: string | null, options: { keep?: boolean } = {}) {
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ path: string | null; entry: Entry }>(() => ({ path, entry: (path ? cache.get(path) : undefined) ?? {} }));

  useEffect(() => {
    const listener = (prefix: string) => {
      if (path?.startsWith(prefix)) setTick((value) => value + 1);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [path]);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(
      (data) => {
        const entry = { data };
        cache.set(path, entry);
        setState({ path, entry });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ path, entry: { error: toApiError(error) } });
      },
    );
    return () => controller.abort();
  }, [path, tick]);

  const current = state.path === path ? state.entry : path ? cache.get(path) : undefined;
  // Pendant une pagination, garder la page précédente évite un clignotement.
  const data = (current?.data ?? (options.keep ? state.entry.data : undefined)) as T | undefined;
  const reload = useCallback(() => setTick((value) => value + 1), []);
  // Vrai quand on affiche l'ancienne réponse en attendant la nouvelle : l'écran l'atténue au lieu de la vider.
  const stale = Boolean(options.keep && current?.data === undefined && !current?.error && state.entry.data !== undefined);
  return { data, error: current?.error, loading: data === undefined && !current?.error, stale, reload };
}

/** Traduit une erreur de l'API : texte connu par code, sinon message du serveur. */
export function useErrorText() {
  const t = useTranslations("errors");
  return useCallback(
    (error: unknown): string => {
      const failure = toApiError(error);
      // Les codes viennent du serveur : seuls ceux qui ont une traduction sont affichés tels quels.
      const key = failure.code as Parameters<typeof t>[0];
      if (t.has(key)) return t(key);
      if (failure.status === 0) return t("NETWORK");
      if (failure.status >= 500) return t("SERVER");
      return failure.message || t("UNKNOWN");
    },
    [t],
  );
}

/**
 * Exécute une écriture : bouton occupé pendant la requête, message de succès,
 * erreur traduite, et rechargement des lectures concernées.
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const errorText = useErrorText();
  const run = useCallback(
    async <T,>(task: () => Promise<T>, options: { success?: string; refresh?: string | string[]; quiet?: boolean } = {}): Promise<T | undefined> => {
      setPending(true);
      try {
        const result = await task();
        if (options.success) toast.success(options.success);
        for (const prefix of [options.refresh ?? []].flat()) invalidate(prefix);
        return result;
      } catch (error) {
        if (!options.quiet) toast.error(errorText(error));
        if (options.quiet) throw error;
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [errorText],
  );
  /** Variante qui dit seulement si l’écriture a réussi : pratique pour fermer une boîte de dialogue. */
  const attempt = useCallback(
    async (task: () => Promise<unknown>, options: { success?: string; refresh?: string | string[] } = {}): Promise<boolean> => {
      let ok = false;
      await run(async () => {
        await task();
        ok = true;
      }, options);
      return ok;
    },
    [run],
  );
  /** Affiche une erreur déjà reçue, avec le même texte qu'une écriture qui échoue. */
  const fail = useCallback((error: unknown) => void toast.error(errorText(error)), [errorText]);
  return { run, attempt, fail, pending };
}

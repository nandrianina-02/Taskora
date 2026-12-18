"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { useForm, type DefaultValues, type FieldValues, type Path, type UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { ApiError } from "./api";

/**
 * Formulaire validé par le même schéma zod que l'API (CDC 18) : une saisie
 * refusée l'est avant l'envoi, avec le même motif.
 */
export function useZodForm<S extends z.ZodType<FieldValues, FieldValues>>(schema: S, defaultValues?: DefaultValues<z.input<S>>) {
  return useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema as never) as never,
    defaultValues,
    mode: "onTouched",
  });
}

/** Les messages des schémas sont des clés (« tooShort ») : on les traduit ici. */
export function useFieldError() {
  const t = useTranslations("validation");
  return useCallback(
    (message: string | undefined): string | undefined => {
      if (!message) return undefined;
      const key = message as Parameters<typeof t>[0];
      return t.has(key) ? t(key) : t("invalid");
    },
    [t],
  );
}

/** Reporte sur les champs les erreurs 422 renvoyées par l'API. Renvoie vrai si au moins un champ a été marqué. */
export function applyServerErrors<T extends FieldValues>(form: UseFormReturn<T, unknown, FieldValues>, error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 422) return false;
  const fields = error.fieldErrors;
  let marked = false;
  for (const [path, message] of Object.entries(fields)) {
    if (!path) continue;
    form.setError(path as Path<T>, { type: "server", message });
    marked = true;
  }
  return marked;
}

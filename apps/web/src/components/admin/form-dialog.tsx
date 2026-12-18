"use client";

import { Button, Dialog, DialogActions, DialogContent, toast } from "@taskora/ui";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState, type ReactNode } from "react";
import type { DefaultValues, FieldValues, UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { toApiError } from "@/lib/api";
import { applyServerErrors, useZodForm } from "@/lib/forms";
import { invalidate, useErrorText } from "@/lib/hooks";

/**
 * Texte d'une erreur de l'API vue depuis l'administration. Les messages du
 * serveur sont rédigés en français et sont les plus précis : on les garde en
 * français, et on les traduit en anglais pour les codes propres à l'équipe
 * (double validation, auto-traitement, paiement manuel…).
 */
export function useAdminErrorText() {
  const base = useErrorText();
  const t = useTranslations("admin.errors");
  const locale = useLocale();
  return useCallback(
    (error: unknown): string => {
      const key = toApiError(error).code as Parameters<typeof t>[0];
      if (locale !== "fr" && t.has(key)) return t(key);
      return base(error);
    },
    [base, t, locale],
  );
}

/** Écriture de l'équipe : message de succès, erreur traduite, lectures rechargées. */
export function useAdminAction() {
  const [pending, setPending] = useState(false);
  const errorText = useAdminErrorText();
  const attempt = useCallback(
    async (task: () => Promise<unknown>, options: SubmitOptions = {}): Promise<boolean> => {
      setPending(true);
      try {
        await task();
      } catch (error) {
        toast.error(errorText(error));
        return false;
      } finally {
        setPending(false);
      }
      if (options.success) toast.success(options.success);
      for (const prefix of [options.refresh ?? []].flat()) invalidate(prefix);
      return true;
    },
    [errorText],
  );
  return { attempt, pending, errorText };
}

interface SubmitOptions {
  success?: string;
  refresh?: string | string[];
}

/**
 * Envoi d'un formulaire validé : erreurs 422 reportées sur les champs, autres
 * erreurs en message, lectures concernées rechargées. Renvoie vrai en cas de
 * succès, pour fermer une boîte de dialogue ou vider un champ.
 */
export function useSubmit<T extends FieldValues, O>(form: UseFormReturn<T, unknown, O>, task: (values: O) => Promise<unknown>, options: SubmitOptions = {}) {
  const errorText = useAdminErrorText();
  return (after?: () => void) =>
    form.handleSubmit(async (values) => {
      try {
        await task(values);
      } catch (error) {
        if (!applyServerErrors(form as never, error)) toast.error(errorText(error));
        return;
      }
      if (options.success) toast.success(options.success);
      for (const prefix of [options.refresh ?? []].flat()) invalidate(prefix);
      after?.();
    });
}

/**
 * Formulaire en boîte de dialogue, validé par le schéma partagé avec l'API
 * (CDC 18). Les valeurs de départ sont rechargées à chaque ouverture : on
 * édite toujours l'état courant, jamais une saisie abandonnée.
 */
export function FormDialog<S extends z.ZodType<FieldValues, FieldValues>>({
  trigger,
  title,
  description,
  schema,
  defaults,
  onSubmit,
  submitLabel,
  danger,
  wide,
  success,
  refresh,
  children,
}: {
  trigger: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  schema: S;
  defaults: DefaultValues<z.input<S>>;
  onSubmit: (values: z.output<S>) => Promise<unknown>;
  submitLabel: string;
  danger?: boolean;
  wide?: boolean;
  success?: string;
  refresh?: string | string[];
  children: (form: UseFormReturn<z.input<S>, unknown, z.output<S>>) => ReactNode;
}) {
  const t = useTranslations("common");
  const [open, setOpen] = useState(false);
  const form = useZodForm(schema, defaults);
  const submit = useSubmit(form, onSubmit, { success, refresh });
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) form.reset(defaults);
        setOpen(value);
      }}
    >
      <span
        className="contents"
        onClick={() => {
          form.reset(defaults);
          setOpen(true);
        }}
      >
        {trigger}
      </span>
      <DialogContent title={title} description={description} closeLabel={t("close")} wide={wide}>
        <form onSubmit={submit(() => setOpen(false))} className="flex flex-col gap-4" noValidate>
          {children(form)}
          <DialogActions>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" variant={danger ? "danger" : "primary"} pending={form.formState.isSubmitting}>
              {submitLabel}
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { Button, Field, Notice } from "@taskora/ui";
import { resetPasswordSchema } from "@taskora/validation";
import { CircleCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AUTH_FIELD, PasswordInput } from "@/components/auth/parts";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useFieldError, useZodForm } from "@/lib/forms";
import { useAction, useErrorText } from "@/lib/hooks";

export function ResetForm({ token }: { token: string }) {
  const t = useTranslations("auth.reset");
  const fieldError = useFieldError();
  const errorText = useErrorText();
  const { run, pending } = useAction();
  const [done, setDone] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const form = useZodForm(resetPasswordSchema, { token, password: "" });
  const submit = form.handleSubmit(async (values) => {
    if (values.password !== confirm) return setMismatch(true);
    setMismatch(false);
    setFailure(null);
    try {
      await run(() => api("/auth/reset-password", { body: values }), { quiet: true });
      setDone(true);
    } catch (error) {
      setFailure(errorText(error));
    }
  });
  if (done) {
    return (
      <Notice tone="success" icon={<CircleCheck />} title={t("doneTitle")}>
        <p>{t("doneBody")}</p>
        <Link href="/login" className="mt-2 inline-block font-medium text-accent hover:underline">
          {t("login")}
        </Link>
      </Notice>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="animate-rise stagger-1 flex flex-col gap-5">
      {failure ? <Notice tone="danger">{failure}</Notice> : null}
      <Field label={t("password")} error={fieldError(form.formState.errors.password?.message)}>
        {(props) => <PasswordInput autoComplete="new-password" autoFocus className={AUTH_FIELD} {...props} {...form.register("password")} />}
      </Field>
      <Field label={t("confirm")} error={mismatch ? t("mismatch") : undefined}>
        {(props) => <PasswordInput autoComplete="new-password" className={AUTH_FIELD} value={confirm} onChange={(event) => setConfirm(event.target.value)} {...props} />}
      </Field>
      <Button type="submit" size="lg" pending={pending}>
        {t("submit")}
      </Button>
    </form>
  );
}

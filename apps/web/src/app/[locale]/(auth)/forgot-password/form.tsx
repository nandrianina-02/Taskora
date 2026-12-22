"use client";

import { Button, Field, Input } from "@taskora/ui";
import { emailOnlySchema } from "@taskora/validation";
import { MailCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { AUTH_FIELD } from "@/components/auth/parts";
import { Captcha } from "@/components/captcha";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useFieldError, useZodForm } from "@/lib/forms";
import { useAction } from "@/lib/hooks";

export function ForgotForm({ siteKey }: { siteKey: string | null }) {
  const t = useTranslations("auth.forgot");
  const locale = useLocale();
  const fieldError = useFieldError();
  const { run, pending } = useAction();
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const form = useZodForm(emailOnlySchema, { email: "" });
  // La réponse est la même que le compte existe ou non (CDC 21) : on l'affiche dès que la requête a abouti.
  const submit = form.handleSubmit(async (values) => {
    const done = await run(() => api("/auth/forgot-password", { body: { ...values, captchaToken: captcha } }).then(() => true));
    if (done) setSent(true);
  });
  if (sent) {
    return (
      <div className="animate-rise flex flex-col items-start gap-4">
        <MailCheck className="size-6 text-gain" aria-hidden="true" />
        <h2 className="font-sans text-xl font-semibold tracking-normal text-ink">{t("sentTitle")}</h2>
        <p className="text-[15px] leading-relaxed text-ink-2">{t("sentBody")}</p>
        <Link href="/login" className="text-sm font-medium text-accent hover:underline">
          {t("back")}
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="animate-rise stagger-1 flex flex-col gap-5">
      <Field label={t("email")} error={fieldError(form.formState.errors.email?.message)}>
        {(props) => <Input type="email" autoComplete="email" autoFocus className={AUTH_FIELD} {...props} {...form.register("email")} />}
      </Field>
      <Captcha siteKey={siteKey} locale={locale} onToken={setCaptcha} />
      <Button type="submit" size="lg" pending={pending}>
        {t("submit")}
      </Button>
      <Link href="/login" className="self-start rounded-sm text-sm text-muted hover:text-ink">
        {t("back")}
      </Link>
    </form>
  );
}

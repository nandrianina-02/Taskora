"use client";

import { Button, Field, Input, Notice } from "@taskora/ui";
import { loginSchema, mfaChallengeSchema } from "@taskora/validation";
import { MailWarning, ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Captcha } from "@/components/captcha";
import { GoogleButton, goTo, PasswordInput, safeNext } from "@/components/auth/parts";
import { Link } from "@/i18n/navigation";
import { api, toApiError } from "@/lib/api";
import { useFieldError, useZodForm } from "@/lib/forms";
import { useAction, useErrorText } from "@/lib/hooks";

type LoginResult = { status: "signed_in" } | { status: "mfa_required"; challenge: string };

export function LoginForm({ next, email, googleEnabled, siteKey }: { next: string | null; email: string; googleEnabled: boolean; siteKey: string | null }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const fieldError = useFieldError();
  const errorText = useErrorText();
  const { run, pending } = useAction();
  const [challenge, setChallenge] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const form = useZodForm(loginSchema, { email, password: "" });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    setFailure(null);
    setUnverified(false);
    try {
      const result = await run(() => api<LoginResult>("/auth/login", { body: { ...values, captchaToken: captcha } }), { quiet: true });
      if (result?.status === "mfa_required") setChallenge(result.challenge);
      else goTo(safeNext(next, locale));
    } catch (error) {
      const failed = toApiError(error);
      if (failed.code === "EMAIL_UNVERIFIED") setUnverified(true);
      setFailure(errorText(failed));
    }
  });

  const resend = () =>
    run(() => api("/auth/resend-verification", { body: { email: form.getValues("email") } }), { quiet: true })
      .then(() => setResent(true))
      .catch(() => setResent(true));

  if (challenge) return <MfaStep challenge={challenge} next={next} onBack={() => setChallenge(null)} />;

  return (
    <div className="animate-rise stagger-1">
      {googleEnabled ? <GoogleButton locale={locale} /> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {failure && !unverified ? <Notice tone="danger">{failure}</Notice> : null}
        {unverified ? (
          <Notice tone="warning" icon={<MailWarning />} title={resent ? t("login.resent") : t("login.unverified")}>
            {resent ? null : (
              <Button type="button" variant="link" onClick={() => void resend()}>
                {t("login.resend")}
              </Button>
            )}
          </Notice>
        ) : null}
        <Field label={t("login.email")} error={fieldError(errors.email?.message)}>
          {(props) => <Input type="email" autoComplete="email" autoFocus={!email} {...props} {...form.register("email")} />}
        </Field>
        <Field label={t("login.password")} error={fieldError(errors.password?.message)}>
          {(props) => <PasswordInput autoComplete="current-password" autoFocus={Boolean(email)} {...props} {...form.register("password")} />}
        </Field>
        <div className="-mt-2 text-right">
          <Link href="/forgot-password" className="text-sm text-accent hover:underline">
            {t("login.forgot")}
          </Link>
        </div>
        <Captcha siteKey={siteKey} locale={locale} onToken={setCaptcha} />
        <Button type="submit" size="lg" pending={pending}>
          {t("login.submit")}
        </Button>
      </form>
      <p className="mt-8 text-sm text-muted">
        {t("login.noAccount")}{" "}
        <Link href="/signup" className="font-medium text-accent hover:underline">
          {t("login.signup")}
        </Link>
      </p>
    </div>
  );
}

export function MfaStep({ challenge, next, onBack }: { challenge: string; next: string | null; onBack: () => void }) {
  const t = useTranslations("auth.mfa");
  const locale = useLocale();
  const fieldError = useFieldError();
  const errorText = useErrorText();
  const { run, pending } = useAction();
  const [failure, setFailure] = useState<string | null>(null);
  const form = useZodForm(mfaChallengeSchema, { challenge, code: "" });
  const submit = form.handleSubmit(async (values) => {
    setFailure(null);
    try {
      await run(() => api("/auth/mfa", { body: values }), { quiet: true });
      goTo(safeNext(next, locale));
    } catch (error) {
      setFailure(errorText(error));
      form.setValue("code", "");
    }
  });
  return (
    <form onSubmit={submit} noValidate className="animate-rise flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-1 size-5 shrink-0 text-accent" aria-hidden="true" />
        <div>
          <h2 className="font-sans text-lg font-semibold tracking-normal text-ink">{t("title")}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">{t("body")}</p>
        </div>
      </div>
      {failure ? <Notice tone="danger">{failure}</Notice> : null}
      <Field label={t("code")} error={fieldError(form.formState.errors.code?.message)}>
        {(props) => <Input inputMode="text" autoComplete="one-time-code" autoFocus className="tabular tracking-[0.2em]" maxLength={20} {...props} {...form.register("code")} />}
      </Field>
      <Button type="submit" size="lg" pending={pending}>
        {t("submit")}
      </Button>
      <Button type="button" variant="ghost" onClick={onBack}>
        {t("back")}
      </Button>
    </form>
  );
}

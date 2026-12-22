"use client";

import { Button, Checkbox, Field, Input, Notice, Select } from "@taskora/ui";
import { registerSchema } from "@taskora/validation";
import { MailCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Captcha } from "@/components/captcha";
import { AUTH_FIELD, GoogleButton, PasswordInput } from "@/components/auth/parts";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { applyServerErrors, useFieldError, useZodForm } from "@/lib/forms";
import { useAction, useErrorText } from "@/lib/hooks";

export interface CountryChoice {
  code: string;
  name: string;
  minAge: number;
}

export function SignupForm({ countries, referral, googleEnabled, siteKey }: { countries: CountryChoice[]; referral: string; googleEnabled: boolean; siteKey: string | null }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const locale = useLocale();
  const fieldError = useFieldError();
  const errorText = useErrorText();
  const { run, pending } = useAction();
  const [sent, setSent] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | undefined>();
  const form = useZodForm(registerSchema, {
    firstName: "",
    lastName: "",
    email: "",
    password: "",
    country: "",
    locale,
    birthDate: "",
    referralCode: referral,
    website: "",
  });
  const { errors } = form.formState;
  const minAge = countries.find((country) => country.code === form.watch("country"))?.minAge ?? 18;

  const submit = form.handleSubmit(async (values) => {
    setFailure(null);
    try {
      await run(() => api("/auth/register", { body: { ...values, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, captchaToken: captcha } }), { quiet: true });
      setSent(values.email);
    } catch (error) {
      if (!applyServerErrors(form as never, error)) setFailure(errorText(error));
    }
  });

  if (sent) return <SentNotice email={sent} />;

  return (
    <div className="animate-rise stagger-1">
      {googleEnabled ? <GoogleButton locale={locale} /> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        {failure ? <Notice tone="danger">{failure}</Notice> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t("signup.firstName")} error={fieldError(errors.firstName?.message)}>
            {(props) => <Input autoComplete="given-name" className={AUTH_FIELD} {...props} {...form.register("firstName")} />}
          </Field>
          <Field label={t("signup.lastName")} error={fieldError(errors.lastName?.message)}>
            {(props) => <Input autoComplete="family-name" className={AUTH_FIELD} {...props} {...form.register("lastName")} />}
          </Field>
        </div>
        <Field label={t("signup.email")} error={fieldError(errors.email?.message)}>
          {(props) => <Input type="email" autoComplete="email" className={AUTH_FIELD} {...props} {...form.register("email")} />}
        </Field>
        <Field label={t("signup.password")} hint={t("signup.passwordHint")} error={fieldError(errors.password?.message)}>
          {(props) => <PasswordInput autoComplete="new-password" className={AUTH_FIELD} {...props} {...form.register("password")} />}
        </Field>
        <Field label={t("signup.country")} hint={t("signup.countryHint")} error={fieldError(errors.country?.message)}>
          {(props) => (
            <Select autoComplete="country" className={AUTH_FIELD} {...props} {...form.register("country")}>
              <option value="">{t("signup.countryChoose")}</option>
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={t("signup.birthDate")} hint={t("signup.birthHint", { age: minAge })} error={fieldError(errors.birthDate?.message)}>
            {(props) => <Input type="date" autoComplete="bday" className={AUTH_FIELD} max={new Date().toISOString().slice(0, 10)} {...props} {...form.register("birthDate")} />}
          </Field>
          <Field label={t("signup.referral")} optional={tc("optional")} error={fieldError(errors.referralCode?.message)}>
            {(props) => <Input autoComplete="off" className={`uppercase ${AUTH_FIELD}`} maxLength={16} {...props} {...form.register("referralCode")} />}
          </Field>
        </div>
        <fieldset className="flex flex-col gap-3 border-t border-line pt-5">
          <Consent name="acceptTerms" error={fieldError(errors.acceptTerms?.message)} form={form}>
            {t.rich("signup.acceptTerms", { terms: (chunks) => <Link href="/terms" target="_blank" className="font-medium text-accent underline underline-offset-2">{chunks}</Link> })}
          </Consent>
          <Consent name="acceptPrivacy" error={fieldError(errors.acceptPrivacy?.message)} form={form}>
            {t.rich("signup.acceptPrivacy", { privacy: (chunks) => <Link href="/privacy" target="_blank" className="font-medium text-accent underline underline-offset-2">{chunks}</Link> })}
          </Consent>
        </fieldset>
        <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" {...form.register("website")} />
        <Captcha siteKey={siteKey} locale={locale} onToken={setCaptcha} />
        <Button type="submit" size="lg" pending={pending}>
          {t("signup.submit")}
        </Button>
      </form>
      <p className="mt-8 text-sm text-muted">
        {t("signup.hasAccount")}{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          {t("signup.login")}
        </Link>
      </p>
    </div>
  );
}

function Consent({ name, error, form, children }: { name: "acceptTerms" | "acceptPrivacy"; error: string | undefined; form: ReturnType<typeof useZodForm<typeof registerSchema>>; children: React.ReactNode }) {
  return (
    <div>
      <label className="flex items-start gap-3 text-sm leading-relaxed text-ink-2">
        <Checkbox className="mt-0.5" aria-invalid={error ? true : undefined} {...form.register(name)} />
        <span>{children}</span>
      </label>
      {error ? <p className="animate-fade mt-1 pl-7 text-[13px] text-danger">{error}</p> : null}
    </div>
  );
}

function SentNotice({ email }: { email: string }) {
  const t = useTranslations("auth.signup");
  const { run, pending } = useAction();
  const [again, setAgain] = useState(false);
  return (
    <div className="animate-rise flex flex-col items-start gap-4">
      <MailCheck className="size-6 text-gain" aria-hidden="true" />
      <h2 className="font-sans text-xl font-semibold tracking-normal text-ink">{t("sentTitle")}</h2>
      <p className="text-[15px] leading-relaxed text-ink-2">{t("sentBody", { email })}</p>
      <Button
        variant="secondary"
        pending={pending}
        disabled={again}
        onClick={() =>
          void run(() => api("/auth/resend-verification", { body: { email } }).then(() => true), { success: t("resent") }).then((done) => {
            if (done) setAgain(true);
          })
        }
      >
        {t("resend")}
      </Button>
    </div>
  );
}

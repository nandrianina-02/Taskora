"use client";

import { Button, Checkbox, Field, Input, Loader, Notice, Select } from "@taskora/ui";
import { googleCompleteSchema } from "@taskora/validation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { goTo } from "@/components/auth/parts";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useFieldError, useZodForm } from "@/lib/forms";
import { useAction, useErrorText } from "@/lib/hooks";
import { MfaStep } from "../../login/form";
import type { CountryChoice } from "../../signup/form";

export function GoogleReturn({ status, challenge, ticket, code, countries }: { status: string; challenge: string; ticket: string; code: string; countries: CountryChoice[] }) {
  const t = useTranslations("auth.google");
  const tErrors = useTranslations("errors");
  const locale = useLocale();

  useEffect(() => {
    if (status === "signed_in") goTo(`/${locale}/app`);
  }, [status, locale]);

  if (status === "signed_in") return <Loader label={t("working")} />;
  if (status === "mfa" && challenge) return <MfaStep challenge={challenge} next={null} onBack={() => goTo(`/${locale}/login`)} />;
  if (status === "signup" && ticket) return <CompleteForm ticket={ticket} countries={countries} />;
  const key = code as Parameters<typeof tErrors>[0];
  return (
    <div className="flex flex-col gap-5">
      <Notice tone="danger" title={t("errorTitle")}>
        {code && tErrors.has(key) ? tErrors(key) : t("errorBody")}
      </Notice>
      <Link href="/login" className="text-sm font-medium text-accent hover:underline">
        {t("retry")}
      </Link>
    </div>
  );
}

function CompleteForm({ ticket, countries }: { ticket: string; countries: CountryChoice[] }) {
  const t = useTranslations("auth");
  const locale = useLocale();
  const fieldError = useFieldError();
  const errorText = useErrorText();
  const { run, pending } = useAction();
  const [failure, setFailure] = useState<string | null>(null);
  const form = useZodForm(googleCompleteSchema, { ticket, country: "", birthDate: "", locale: locale as "fr" | "en" });
  const { errors } = form.formState;
  const minAge = countries.find((country) => country.code === form.watch("country"))?.minAge ?? 18;
  const submit = form.handleSubmit(async (values) => {
    setFailure(null);
    try {
      await run(() => api("/auth/google/complete", { body: values }), { quiet: true });
      goTo(`/${locale}/app`);
    } catch (error) {
      setFailure(errorText(error));
    }
  });
  return (
    <form onSubmit={submit} noValidate className="animate-rise stagger-1 flex flex-col gap-5">
      {failure ? <Notice tone="danger">{failure}</Notice> : null}
      <Field label={t("signup.country")} hint={t("signup.countryHint")} error={fieldError(errors.country?.message)}>
        {(props) => (
          <Select {...props} {...form.register("country")}>
            <option value="">{t("signup.countryChoose")}</option>
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("signup.birthDate")} hint={t("signup.birthHint", { age: minAge })} error={fieldError(errors.birthDate?.message)}>
        {(props) => <Input type="date" max={new Date().toISOString().slice(0, 10)} {...props} {...form.register("birthDate")} />}
      </Field>
      <fieldset className="flex flex-col gap-3 border-t border-line pt-5">
        {(["acceptTerms", "acceptPrivacy"] as const).map((name) => (
          <div key={name}>
            <label className="flex items-start gap-3 text-sm leading-relaxed text-ink-2">
              <Checkbox className="mt-0.5" {...form.register(name)} />
              <span>
                {name === "acceptTerms"
                  ? t.rich("signup.acceptTerms", { terms: (chunks) => <Link href="/terms" target="_blank" className="text-accent underline underline-offset-2">{chunks}</Link> })
                  : t.rich("signup.acceptPrivacy", { privacy: (chunks) => <Link href="/privacy" target="_blank" className="text-accent underline underline-offset-2">{chunks}</Link> })}
              </span>
            </label>
            {errors[name] ? <p className="mt-1 pl-7 text-[13px] text-danger">{fieldError(errors[name]?.message)}</p> : null}
          </div>
        ))}
      </fieldset>
      <Button type="submit" size="lg" pending={pending}>
        {t("google.submit")}
      </Button>
    </form>
  );
}

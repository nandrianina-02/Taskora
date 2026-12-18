"use client";

import { Button, Field, Input, Select, Textarea, toast } from "@taskora/ui";
import { FILE_RULES } from "@taskora/shared";
import { changeCountrySchema, changeEmailSchema, testimonialSchema, updateProfileSchema } from "@taskora/validation";
import { Camera, Send } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { ErrorState, RowsSkeleton } from "@/components/app/data";
import { SettingsSection } from "@/components/member/settings";
import { useAccount } from "@/components/member/shell";
import { api } from "@/lib/api";
import type { Account, PublicCountries } from "@/lib/api-types";
import { countryLabel } from "@/lib/format";
import { applyServerErrors, useFieldError, useZodForm } from "@/lib/forms";
import { invalidate, useAction, useApi, useErrorText } from "@/lib/hooks";
import { ReauthFields, reauthKind } from "@/components/member/reauth";

function Avatar({ account }: { account: Account }) {
  const t = useTranslations("member.settings.profile");
  const errorText = useErrorText();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const initials = `${account.firstName[0] ?? ""}${account.lastName[0] ?? ""}`.toUpperCase();
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!(FILE_RULES.avatar.mimes as readonly string[]).includes(file.type) || file.size > FILE_RULES.avatar.maxBytes) {
      toast.error(t("avatarHint"));
      return;
    }
    const form = new FormData();
    form.append("file", file);
    setBusy(true);
    try {
      await api("/users/me/avatar", { form });
      toast.success(t("avatarSaved"));
      invalidate("/users/me");
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <div className="flex items-center gap-5">
      {account.avatarFileId ? (
        // Photo servie par l'API derrière la session : pas d'optimiseur d'image public devant.
        <img src={`/api/v1/files/${account.avatarFileId}`} alt="" width={64} height={64} className="size-16 rounded-full border border-line object-cover" />
      ) : (
        <span className="flex size-16 items-center justify-center rounded-full bg-night text-lg font-semibold text-night-ink">{initials || "?"}</span>
      )}
      <div>
        <input ref={input} type="file" accept={FILE_RULES.avatar.mimes.join(",")} className="sr-only" tabIndex={-1} onChange={(event) => void upload(event.target.files?.[0])} />
        <Button type="button" variant="secondary" size="sm" pending={busy} onClick={() => input.current?.click()}>
          <Camera />
          {t("change")}
        </Button>
        <p className="mt-1.5 text-xs text-muted">{t("avatarHint")}</p>
      </div>
    </div>
  );
}

function ProfileForm({ account }: { account: Account }) {
  const t = useTranslations("member.settings.profile");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const fieldError = useFieldError();
  const { run, fail, pending } = useAction();
  const zones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return [account.timezone];
    }
  }, [account.timezone]);
  const form = useZodForm(updateProfileSchema, { firstName: account.firstName, lastName: account.lastName, phone: account.phone ?? "", locale: account.locale as "fr" | "en", timezone: account.timezone });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      await run(() => api("/users/me", { method: "PATCH", body: values }), { quiet: true, success: tCommon("saved"), refresh: "/users/me" });
      // Changer de langue change aussi l'adresse des pages : on rejoint la nouvelle.
      if (values.locale && values.locale !== locale) window.location.assign(`/${values.locale}/app/settings`);
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("firstName")} error={fieldError(errors.firstName?.message)}>
          {(props) => <Input autoComplete="given-name" {...props} {...form.register("firstName")} />}
        </Field>
        <Field label={t("lastName")} error={fieldError(errors.lastName?.message)}>
          {(props) => <Input autoComplete="family-name" {...props} {...form.register("lastName")} />}
        </Field>
      </div>
      <Field label={t("phone")} hint={t("phoneHint")} optional={tCommon("optional")} error={fieldError(errors.phone?.message)}>
        {(props) => <Input type="tel" autoComplete="tel" inputMode="tel" {...props} {...form.register("phone")} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("locale")} error={fieldError(errors.locale?.message)}>
          {(props) => (
            <Select {...props} {...form.register("locale")}>
              <option value="fr">{tCommon("locales.fr")}</option>
              <option value="en">{tCommon("locales.en")}</option>
            </Select>
          )}
        </Field>
        <Field label={t("timezone")} error={fieldError(errors.timezone?.message)}>
          {(props) => (
            <Select {...props} {...form.register("timezone")}>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <div>
        <Button type="submit" pending={pending}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

function EmailForm({ account }: { account: Account }) {
  const t = useTranslations("member.settings.profile.email");
  const fieldError = useFieldError();
  const { run, fail, pending } = useAction();
  const form = useZodForm(changeEmailSchema, { email: "", password: "", code: "" });
  const { errors } = form.formState;
  // Le mot de passe s'il existe, même avec la double authentification ; sinon
  // la preuve que l'API demande à un compte Google.
  const kind = account.hasPassword ? "password" : reauthKind(account);
  const submit = form.handleSubmit(async (values) => {
    try {
      await run(() => api("/users/me/email", { body: { email: values.email, password: values.password || undefined, code: values.code || undefined } }), { quiet: true, success: t("sent") });
      form.reset();
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">
        {t("current")} : <span className="font-medium text-ink">{account.email}</span>
      </p>
      <Field label={t("new")} error={fieldError(errors.email?.message)}>
        {(props) => <Input type="email" autoComplete="email" {...props} {...form.register("email")} />}
      </Field>
      <ReauthFields
        kind={kind}
        value={{ password: form.watch("password") ?? "", code: form.watch("code") ?? "" }}
        onChange={(next) => {
          form.setValue("password", next.password);
          form.setValue("code", next.code);
        }}
        errors={{ password: fieldError(errors.password?.message), code: fieldError(errors.code?.message) }}
      />
      <div>
        <Button type="submit" variant="secondary" pending={pending}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}

function CountryForm({ account }: { account: Account }) {
  const t = useTranslations("member.settings.profile.country");
  const locale = useLocale();
  const fieldError = useFieldError();
  const countries = useApi<PublicCountries>("/public/countries");
  const { run, fail, pending } = useAction();
  const form = useZodForm(changeCountrySchema, { country: "", reason: "" });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      await run(() => api("/users/me/country", { body: values }), { quiet: true, success: t("sent"), refresh: "/support" });
      form.reset();
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });
  const choices = (countries.data ?? []).filter((country) => country.enabled && country.code !== account.country);
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">
        {t("current")} : <span className="font-medium text-ink">{countryLabel(account.country, locale)}</span>
      </p>
      <Field label={t("new")} error={fieldError(errors.country?.message)}>
        {(props) => (
          <Select {...props} {...form.register("country")}>
            <option value="" />
            {choices.map((country) => (
              <option key={country.code} value={country.code}>
                {locale === "fr" ? country.nameFr : country.nameEn}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("reason")} error={fieldError(errors.reason?.message)}>
        {(props) => <Textarea rows={3} maxLength={500} {...props} {...form.register("reason")} />}
      </Field>
      <div>
        <Button type="submit" variant="secondary" pending={pending}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}

function TestimonialForm({ account }: { account: Account }) {
  const t = useTranslations("member.settings.profile.testimonial");
  const fieldError = useFieldError();
  const { run, fail, pending } = useAction();
  const [sent, setSent] = useState(false);
  const form = useZodForm(testimonialSchema, { body: "", displayName: `${account.firstName} ${account.lastName[0] ?? ""}.`.trim() });
  const { errors } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      await run(() => api("/users/me/testimonial", { body: values }), { quiet: true, success: t("sent") });
      setSent(true);
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });
  if (sent) return <p className="text-sm text-ink-2">{t("sent")}</p>;
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t("text")} error={fieldError(errors.body?.message)}>
        {(props) => <Textarea rows={4} maxLength={600} {...props} {...form.register("body")} />}
      </Field>
      <Field label={t("name")} error={fieldError(errors.displayName?.message)}>
        {(props) => <Input maxLength={60} {...props} {...form.register("displayName")} />}
      </Field>
      <div>
        <Button type="submit" variant="secondary" pending={pending}>
          <Send />
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}

export default function ProfileSettingsPage() {
  const t = useTranslations("member.settings.profile");
  const account = useAccount();
  const data = account.data;
  if (account.error && !data) return <ErrorState error={account.error} onRetry={account.reload} />;
  if (!data) return <RowsSkeleton rows={6} />;
  return (
    <div>
      <SettingsSection title={t("avatar")} index={0}>
        <Avatar account={data} />
      </SettingsSection>
      <SettingsSection title={t("title")} index={1}>
        <ProfileForm account={data} />
      </SettingsSection>
      <SettingsSection title={t("email.title")} index={2}>
        <EmailForm account={data} />
      </SettingsSection>
      <SettingsSection title={t("country.title")} description={t("country.body")} index={3}>
        <CountryForm account={data} />
      </SettingsSection>
      <SettingsSection title={t("testimonial.title")} description={t("testimonial.body")} index={4} className="border-b-0">
        <TestimonialForm account={data} />
      </SettingsSection>
    </div>
  );
}

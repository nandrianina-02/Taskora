import { Notice } from "@taskora/ui";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthHeading } from "@/components/auth/shell";
import type { Locale } from "@/i18n/routing";
import type { PublicCountries, PublicSettings } from "@/lib/api-types";
import { publicApi } from "@/lib/server-api";
import { SignupForm } from "./form";

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<{ ref?: string }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth.signup" });
  return { title: t("title") };
}

export default async function SignupPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [{ ref }, t, settings, countries] = await Promise.all([searchParams, getTranslations("auth.signup"), publicApi<PublicSettings>("/settings", locale, 60), publicApi<PublicCountries>("/countries", locale, 600)]);
  const open = settings?.values["platform.signupOpen"] !== false;
  const choices = (countries ?? [])
    .filter((country) => country.signupAllowed)
    .map((country) => ({ code: country.code, name: locale === "fr" ? country.nameFr : country.nameEn, minAge: country.minAge }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  return (
    <>
      <AuthHeading title={t("title")} description={t("description")} />
      {open ? <SignupForm countries={choices} referral={ref ?? ""} googleEnabled={settings?.googleEnabled ?? false} siteKey={settings?.turnstileSiteKey ?? null} /> : <Notice tone="warning">{t("closed")}</Notice>}
    </>
  );
}

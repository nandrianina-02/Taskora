import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthHeading } from "@/components/auth/shell";
import type { Locale } from "@/i18n/routing";
import type { PublicCountries } from "@/lib/api-types";
import { publicApi } from "@/lib/server-api";
import { GoogleReturn } from "./view";

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<{ status?: string; challenge?: string; ticket?: string; code?: string }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth.google" });
  return { title: t("title") };
}

/** Retour de Google, après passage par l'API (CDC 4.1). */
export default async function GooglePage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [query, t, countries] = await Promise.all([searchParams, getTranslations("auth.google"), publicApi<PublicCountries>("/countries", locale, 600)]);
  const choices = (countries ?? [])
    .filter((country) => country.signupAllowed)
    .map((country) => ({ code: country.code, name: locale === "fr" ? country.nameFr : country.nameEn, minAge: country.minAge }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
  return (
    <>
      <AuthHeading title={query.status === "signup" ? t("completeTitle") : t("title")} description={query.status === "signup" ? t("completeBody") : undefined} />
      <GoogleReturn status={query.status ?? "error"} challenge={query.challenge ?? ""} ticket={query.ticket ?? ""} code={query.code ?? ""} countries={choices} />
    </>
  );
}

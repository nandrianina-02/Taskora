import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthHeading } from "@/components/auth/shell";
import type { Locale } from "@/i18n/routing";
import type { PublicSettings } from "@/lib/api-types";
import { publicApi } from "@/lib/server-api";
import { LoginForm } from "./form";

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<{ next?: string; email?: string }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth.login" });
  return { title: t("title") };
}

export default async function LoginPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [{ next, email }, t, settings] = await Promise.all([searchParams, getTranslations("auth.login"), publicApi<PublicSettings>("/settings", locale, 60)]);
  return (
    <>
      <AuthHeading title={t("title")} description={t("description")} />
      <LoginForm next={next ?? null} email={email ?? ""} googleEnabled={settings?.googleEnabled ?? false} siteKey={settings?.turnstileSiteKey ?? null} />
    </>
  );
}

import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthHeading } from "@/components/auth/shell";
import type { Locale } from "@/i18n/routing";
import type { PublicSettings } from "@/lib/api-types";
import { publicApi } from "@/lib/server-api";
import { ForgotForm } from "./form";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth.forgot" });
  return { title: t("title") };
}

export default async function ForgotPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, settings] = await Promise.all([getTranslations("auth.forgot"), publicApi<PublicSettings>("/settings", locale, 60)]);
  return (
    <>
      <AuthHeading title={t("title")} description={t("description")} />
      <ForgotForm siteKey={settings?.turnstileSiteKey ?? null} />
    </>
  );
}

import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthHeading } from "@/components/auth/shell";
import { TokenAction } from "@/components/auth/token-action";
import type { Locale } from "@/i18n/routing";

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<{ token?: string }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth.confirmEmail" });
  return { title: t("title") };
}

export default async function ConfirmEmailPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [{ token }, t] = await Promise.all([searchParams, getTranslations("auth.confirmEmail")]);
  return (
    <>
      <AuthHeading title={t("title")} />
      <TokenAction kind="email" token={token ?? ""} />
    </>
  );
}

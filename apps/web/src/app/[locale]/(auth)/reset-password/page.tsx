import { Notice } from "@taskora/ui";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AuthHeading } from "@/components/auth/shell";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { ResetForm } from "./form";

type Props = { params: Promise<{ locale: Locale }>; searchParams: Promise<{ token?: string }> };

export async function generateMetadata({ params }: Props) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "auth.reset" });
  return { title: t("title") };
}

export default async function ResetPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [{ token }, t] = await Promise.all([searchParams, getTranslations("auth")]);
  return (
    <>
      <AuthHeading title={t("reset.title")} description={t("reset.description")} />
      {token ? (
        <ResetForm token={token} />
      ) : (
        <Notice tone="warning">
          {t("reset.missing")}{" "}
          <Link href="/forgot-password" className="text-accent underline underline-offset-2">
            {t("forgot.title")}
          </Link>
        </Notice>
      )}
    </>
  );
}

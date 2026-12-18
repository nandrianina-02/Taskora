import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro } from "@/components/site/blocks";
import type { Locale } from "@/i18n/routing";
import type { PublicSettings } from "@/lib/api-types";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";
import { ContactForm } from "./form";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.contactPage" });
  return pageMetadata(locale, "/contact", t("title"), t("description"));
}

export default async function ContactPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.contactPage");
  const settings = await publicApi<PublicSettings>("/settings", locale);
  return (
    <>
      <PageIntro title={t("title")} lead={t("description")} />
      <div className="mx-auto max-w-6xl px-5 py-12 lg:px-8 lg:py-16">
        <ContactForm siteKey={settings?.turnstileSiteKey ?? null} />
      </div>
    </>
  );
}

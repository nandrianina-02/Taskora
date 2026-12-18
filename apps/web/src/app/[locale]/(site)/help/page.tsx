import { Button, stagger } from "@taskora/ui";
import { BookOpen, CircleAlert, KeyRound, ListChecks, Scale, Wallet } from "lucide-react";
import NextLink from "next/link";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro } from "@/components/site/blocks";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.helpPage" });
  return pageMetadata(locale, "/help", t("title"), t("description"));
}

const GUIDES = [
  { key: "start", icon: ListChecks },
  { key: "missing", icon: CircleAlert },
  { key: "refused", icon: Scale },
  { key: "withdraw", icon: Wallet },
  { key: "security", icon: KeyRound },
  { key: "privacy", icon: BookOpen },
] as const;

export default async function HelpPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.helpPage");
  return (
    <>
      <PageIntro title={t("title")} lead={t("lead")}>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <NextLink href={`/${locale}/app/support`}>{t("ticket")}</NextLink>
          </Button>
          <Button asChild variant="secondary">
            <Link href="/faq">{t("faq")}</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/contact">{t("contact")}</Link>
          </Button>
        </div>
      </PageIntro>
      <div className="mx-auto max-w-6xl px-5 py-12 lg:px-8 lg:py-16">
        <ul className="grid gap-px border-y border-line bg-line md:grid-cols-2">
          {GUIDES.map((guide, index) => (
            <li key={guide.key} className={`animate-rise ${stagger(index + 1)} flex gap-4 bg-canvas py-7 md:px-6 md:odd:pl-0`}>
              <guide.icon className="mt-1 size-5 shrink-0 text-ink-2" aria-hidden="true" />
              <div>
                <h2 className="font-sans text-[17px] font-semibold tracking-normal text-ink">{t(`guides.${guide.key}.title`)}</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{t(`guides.${guide.key}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

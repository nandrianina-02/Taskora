import { Notice } from "@taskora/ui";
import { PauseCircle } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro, Section } from "@/components/site/blocks";
import { ChannelTable } from "@/components/site/channels";
import type { Locale } from "@/i18n/routing";
import type { PublicChannels, PublicSettings } from "@/lib/api-types";
import { settingText, usd } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.payoutsPage" });
  return pageMetadata(locale, "/payouts", t("title"), t("description"));
}

export default async function PayoutsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.payoutsPage");
  const [channels, settings] = await Promise.all([publicApi<PublicChannels>("/payout-channels", locale), publicApi<PublicSettings>("/settings", locale)]);
  const values = settings?.values ?? {};
  const identityAbove = settingText(values["withdrawals.identityAbove"]);
  const checks = [
    t("checks.items.age", { days: Number(values["withdrawals.minAccountAgeDays"] ?? 7) }),
    t("checks.items.password", { hours: Number(values["withdrawals.passwordCooldownHours"] ?? 24) }),
    t("checks.items.method", { hours: Number(values["withdrawals.methodCooldownHours"] ?? 48) }),
    ...(identityAbove ? [t("checks.items.identity", { amount: usd(Math.round(Number(identityAbove) * 1_000_000), locale) })] : []),
    t("checks.items.once"),
  ];
  return (
    <>
      <PageIntro title={t("title")} lead={t("lead")}>
        {values["withdrawals.paused"] === true ? <Notice tone="warning" icon={<PauseCircle />} title={t("paused")} /> : null}
      </PageIntro>
      <section className="border-b border-line">
        <div className="mx-auto max-w-6xl px-5 py-12 lg:px-8">
          <ChannelTable channels={channels} locale={locale} />
        </div>
      </section>
      <Section title={t("checks.title")}>
        <ul className="border-t border-line">
          {checks.map((line) => (
            <li key={line} className="border-b border-line py-4 text-[15px] text-ink-2">
              {line}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

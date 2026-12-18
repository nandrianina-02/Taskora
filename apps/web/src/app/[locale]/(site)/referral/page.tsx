import { Button, Notice } from "@taskora/ui";
import { ArrowRight, Ban, PauseCircle } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro, Section } from "@/components/site/blocks";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { PublicSettings } from "@/lib/api-types";
import { percent, usd } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.referralPage" });
  return pageMetadata(locale, "/referral", t("title"), t("description"));
}

const dollars = (value: unknown, locale: string) => usd(Math.round(Number(value ?? 0) * 1_000_000), locale);

export default async function ReferralPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.referralPage");
  const settings = await publicApi<PublicSettings>("/settings", locale);
  const values = settings?.values ?? {};
  const enabled = settings?.flags.referral ?? true;
  const terms = [
    values["referral.mode"] === "FIXED"
      ? t("fixed", { amount: dollars(values["referral.fixed"], locale) })
      : t("percent", { percent: percent(Number(values["referral.percentBps"] ?? 0), locale), days: Number(values["referral.durationDays"] ?? 0) }),
    t("qualify", { amount: dollars(values["referral.minEarned"], locale), missions: Number(values["referral.minMissions"] ?? 0) }),
    t("caps", { max: Number(values["referral.maxReferrals"] ?? 0), cap: dollars(values["referral.monthlyCap"], locale) }),
  ];
  return (
    <>
      <PageIntro title={t("title")} lead={t("lead")}>
        {enabled ? (
          <Button asChild size="lg">
            <Link href="/signup">
              {t("cta")}
              <ArrowRight />
            </Link>
          </Button>
        ) : (
          <Notice tone="warning" icon={<PauseCircle />} title={t("paused")} />
        )}
      </PageIntro>
      {settings ? (
        <section className="border-b border-line">
          <ul className="mx-auto max-w-6xl px-5 py-8 lg:px-8">
            {terms.map((line) => (
              <li key={line} className="border-b border-line py-5 text-[17px] leading-relaxed text-ink last:border-b-0">
                {line}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Section title={t("rules.title")}>
        <ul className="border-t border-line">
          {(["1", "2", "3"] as const).map((key) => (
            <li key={key} className="flex gap-3 border-b border-line py-4 text-[15px] text-ink-2">
              <Ban className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
              {t(`rules.items.${key}`)}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

import { Check } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro, Prose, Section } from "@/components/site/blocks";
import type { Locale } from "@/i18n/routing";
import type { PublicSettings } from "@/lib/api-types";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";
import { settingText } from "@/lib/format";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.about" });
  return pageMetadata(locale, "/about", t("title"), t("description"));
}

export default async function AboutPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.about");
  const settings = await publicApi<PublicSettings>("/settings", locale);
  const value = (key: string) => settingText(settings?.values[key]);
  const operator = [
    { label: t("operator.name"), value: value("platform.legalName") },
    { label: t("operator.address"), value: value("platform.legalAddress") },
    { label: t("operator.registration"), value: value("platform.legalRegistration") },
    { label: t("operator.contact"), value: value("platform.contactEmail") },
  ].filter((row) => row.value);
  return (
    <>
      <PageIntro title={t("title")} lead={t("lead")} />
      <Section title={t("what.title")}>
        <Prose>
          <p>{t("what.body")}</p>
        </Prose>
      </Section>
      <Section title={t("money.title")}>
        <Prose>
          <p>{t("money.body")}</p>
        </Prose>
      </Section>
      <Section title={t("commitments.title")}>
        <ul className="border-t border-line">
          {(["1", "2", "3", "4"] as const).map((key) => (
            <li key={key} className="flex gap-3 border-b border-line py-4 text-[15px] text-ink-2">
              <Check className="mt-0.5 size-4 shrink-0 text-gain" aria-hidden="true" />
              {t(`commitments.items.${key}`)}
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("operator.title")}>
        {operator.length ? (
          <dl className="border-t border-line">
            {operator.map((row) => (
              <div key={row.label} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[180px_1fr]">
                <dt className="text-sm text-muted">{row.label}</dt>
                <dd className="text-[15px] text-ink">{row.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="max-w-prose border-l-2 border-line-strong pl-4 text-[15px] text-ink-2">{t("operator.pending")}</p>
        )}
      </Section>
    </>
  );
}

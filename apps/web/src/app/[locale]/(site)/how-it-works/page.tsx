import { stagger } from "@taskora/ui";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro, Prose, Section } from "@/components/site/blocks";
import type { Locale } from "@/i18n/routing";
import { pageMetadata } from "@/lib/seo";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.how" });
  return pageMetadata(locale, "/how-it-works", t("title"), t("description"));
}

export default async function HowPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site");
  const steps = ["1", "2", "3", "4"] as const;
  return (
    <>
      <PageIntro title={t("how.title")} lead={t("how.lead")} />
      <section className="border-b border-line">
        <ol className="mx-auto max-w-6xl px-5 py-6 lg:px-8">
          {steps.map((step, index) => (
            <li key={step} className={`animate-rise ${stagger(index + 1)} grid gap-2 border-b border-line py-8 last:border-b-0 sm:grid-cols-[120px_minmax(0,1fr)]`}>
              <span className="tabular font-display text-3xl font-bold text-line-strong">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h2 className="text-xl font-semibold text-ink">{t(`home.steps.items.${step}.title`)}</h2>
                <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-2">{t(`home.steps.items.${step}.body`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <Section title={t("how.validation.title")}>
        <Prose>
          <p>{t("how.validation.body")}</p>
        </Prose>
      </Section>
      <Section title={t("how.levels.title")} lead={t("how.levels.body")}>
        <ol className="border-t border-line">
          {(["1", "2", "3", "4"] as const).map((key) => (
            <li key={key} className="flex gap-4 border-b border-line py-4 text-[15px] text-ink-2">
              <span className="tabular w-6 shrink-0 font-semibold text-ink">{key}</span>
              {t(`how.levels.items.${key}`)}
            </li>
          ))}
        </ol>
      </Section>
      <Section title={t("how.refusals.title")}>
        <Prose>
          <p>{t("how.refusals.body")}</p>
        </Prose>
      </Section>
      <Section title={t("how.remedies.title")}>
        <Prose>
          <p>{t("how.remedies.body")}</p>
        </Prose>
      </Section>
    </>
  );
}

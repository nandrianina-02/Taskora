import { Button, stagger } from "@taskora/ui";
import { ArrowRight, Quote } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChannelTable } from "@/components/site/channels";
import { CATEGORY_ICONS, MoreLink, Section } from "@/components/site/blocks";
import { DollarSplit } from "@/components/site/split";
import { JsonLd } from "@/components/site/json-ld";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { Faq, PublicCategories, PublicChannels, PublicSettings, PublicTestimonials } from "@/lib/api-types";
import { countryLabel, date, number, usd } from "@/lib/format";
import { pageMetadata, SITE_URL } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return { ...pageMetadata(locale, "/", t("title"), t("description")), title: { absolute: t("title") } };
}

interface Stats {
  stats: { members: number; missionsPaid: number; withdrawnMicros: string; since: string } | null;
}

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.home");
  const tc = await getTranslations();
  const [settings, categories, channels, stats, testimonials, faq] = await Promise.all([
    publicApi<PublicSettings>("/settings", locale),
    publicApi<PublicCategories>("/categories", locale),
    publicApi<PublicChannels>("/payout-channels", locale),
    publicApi<Stats>("/stats", locale, 600),
    publicApi<PublicTestimonials>("/testimonials", locale, 900),
    publicApi<Faq>("/faq", locale),
  ]);
  const userBps = Number(settings?.values["rewards.userBps"] ?? 6500);
  const reserveBps = Number(settings?.values["rewards.reserveBps"] ?? 1000);
  const featured = (faq ?? []).filter((item) => item.featured).slice(0, 5);
  const steps = ["1", "2", "3", "4"] as const;

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "Taskora", url: SITE_URL, logo: `${SITE_URL}/icon.svg` },
            { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "Taskora", url: `${SITE_URL}/${locale}`, inLanguage: locale, publisher: { "@id": `${SITE_URL}/#organization` } },
          ],
        }}
      />

      <section className="bg-night text-night-ink">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 pb-16 pt-14 lg:grid-cols-[1.2fr_1fr] lg:items-center lg:gap-16 lg:px-8 lg:pb-24 lg:pt-20">
          <div>
            <h1 className="animate-rise text-[2.6rem] font-extrabold leading-[1.04] tracking-[-0.03em] sm:text-6xl">{t("title")}</h1>
            <p className="animate-rise stagger-1 mt-6 max-w-xl text-[17px] leading-relaxed text-night-muted">{t("lead")}</p>
            <div className="animate-rise stagger-2 mt-9 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href="/signup">
                  {t("cta")}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="ghost" className="text-night-ink hover:bg-night-2 hover:text-night-ink">
                <Link href="/how-it-works">{t("secondary")}</Link>
              </Button>
            </div>
            <p className="animate-rise stagger-3 mt-6 text-[13px] text-night-muted">{t("free")}</p>
          </div>
          <DollarSplit userBps={userBps} reserveBps={reserveBps} locale={locale} />
        </div>
      </section>

      <section className="border-b border-line">
        <div className="mx-auto max-w-6xl px-5 py-14 lg:px-8 lg:py-20">
          <h2 className="animate-rise text-2xl font-bold text-ink sm:text-[1.75rem]">{t("steps.title")}</h2>
          <ol className="mt-10 grid gap-px overflow-hidden border-y border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step} className={`animate-rise ${stagger(index + 1)} bg-canvas py-6 sm:px-6 sm:first:pl-0 lg:py-8`}>
                <span className="tabular font-display text-sm font-semibold text-accent">{String(index + 1).padStart(2, "0")}</span>
                <h3 className="mt-3 text-[17px] font-semibold text-ink">{t(`steps.items.${step}.title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{t(`steps.items.${step}.body`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <Section title={t("missions.title")} lead={t("missions.lead")}>
        <ul className="border-t border-line">
          {(categories ?? []).map((category, index) => {
            const Icon = CATEGORY_ICONS[category.code] ?? CATEGORY_ICONS.MICROTASK;
            return (
              <li key={category.code} className={`animate-fade ${stagger(index + 1)} flex items-center gap-4 border-b border-line py-4`}>
                <Icon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{locale === "fr" ? category.nameFr : category.nameEn}</p>
                  <p className="text-sm text-muted">{locale === "fr" ? category.descriptionFr : category.descriptionEn}</p>
                </div>
                <span className="tabular whitespace-nowrap text-sm text-ink-2">{t("missions.count", { count: category.activeOffers })}</span>
              </li>
            );
          })}
        </ul>
        <MoreLink href="/missions">{t("missions.cta")}</MoreLink>
      </Section>

      <Section title={t("rewards.title")} lead={t("rewards.lead")}>
        {/* Le parcours d'une récompense : les deux premiers états se suivent, le troisième est l'issue possible. */}
        <ol className="grid gap-8 sm:grid-cols-3 sm:gap-0">
          {(
            [
              ["pending", "bg-warn"],
              ["available", "bg-gain"],
              ["refused", "bg-danger"],
            ] as const
          ).map(([key, dot], index) => (
            <li key={key} className={`animate-rise ${stagger(index + 1)} sm:pr-8`}>
              <div className="flex items-center gap-3">
                <span className={`size-2.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
                <span className="hidden h-px flex-1 bg-line sm:block" aria-hidden="true" />
              </div>
              <p className="mt-4 text-[15px] font-semibold text-ink">{t(`rewards.${key}.title`)}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted">{t(`rewards.${key}.body`)}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title={t("payouts.title")} lead={t("payouts.lead")}>
        <ChannelTable channels={channels} locale={locale} />
        <MoreLink href="/payouts">{t("payouts.all")}</MoreLink>
      </Section>

      {/* Pas de section vide : les chiffres n'apparaissent qu'une fois l'activité suffisante. */}
      {stats?.stats ? (
        <Section title={t("stats.title")} lead={t("stats.note")}>
          <>
            <dl className="grid gap-8 sm:grid-cols-3">
              {[
                { value: number(stats.stats.members, locale), label: t("stats.members") },
                { value: number(stats.stats.missionsPaid, locale), label: t("stats.missions") },
                { value: usd(stats.stats.withdrawnMicros, locale), label: t("stats.withdrawn") },
              ].map((item) => (
                <div key={item.label} className="border-t border-line pt-4">
                  <dd className="tabular font-display text-4xl font-bold tracking-tight text-ink">{item.value}</dd>
                  <dt className="mt-1 text-sm text-muted">{item.label}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-6 text-[13px] text-muted">{t("stats.since", { date: date(stats.stats.since, locale, "day") })}</p>
          </>
        </Section>
      ) : null}

      {testimonials?.length ? (
        <Section title={t("testimonials.title")} lead={t("testimonials.note")}>
          <div className="grid gap-8 sm:grid-cols-2">
            {testimonials.slice(0, 4).map((item) => (
              <figure key={item.id} className="border-t border-line pt-5">
                <Quote className="size-4 text-muted" aria-hidden="true" />
                <blockquote className="mt-3 text-[15px] leading-relaxed text-ink">{item.body}</blockquote>
                <figcaption className="mt-3 text-sm text-muted">
                  {item.displayName}
                  {item.country ? ` · ${countryLabel(item.country, locale)}` : ""}
                </figcaption>
              </figure>
            ))}
          </div>
        </Section>
      ) : null}

      {featured.length ? (
        <Section title={t("faq.title")}>
          <div className="border-t border-line">
            {featured.map((item) => (
              <details key={item.id} className="group border-b border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <span className="text-muted transition-transform group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="animate-fade pb-5 pr-8 text-[15px] leading-relaxed text-ink-2">{item.answer}</p>
              </details>
            ))}
          </div>
          <MoreLink href="/faq">{t("faq.all")}</MoreLink>
        </Section>
      ) : null}

      <section className="bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-16 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div>
            <h2 className="text-2xl font-bold text-ink sm:text-3xl">{t("final.title")}</h2>
            <p className="mt-2 max-w-xl text-[15px] text-muted">{t("final.body")}</p>
          </div>
          <Button asChild size="lg">
            <Link href="/signup">
              {tc("site.nav.signup")}
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}

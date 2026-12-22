import { Button, stagger } from "@taskora/ui";
import { ArrowRight, Quote } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChannelTable } from "@/components/site/channels";
import { CATEGORY_ICONS, MoreLink, Section } from "@/components/site/blocks";
import { Advantages, MemberPreview, OfferPreview } from "@/components/site/home";
import { RevealOnScroll } from "@/components/site/reveal";
import { DollarSplit } from "@/components/site/split";
import { JsonLd } from "@/components/site/json-ld";
import { Link } from "@/i18n/navigation";
import type { Locale, PublicPath } from "@/i18n/routing";
import type { Faq, PublicCategories, PublicChannels, PublicOffers, PublicSettings, PublicTestimonials } from "@/lib/api-types";
import { countryLabel, date, number, percent, usd } from "@/lib/format";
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

const dollars = (value: unknown, locale: string) => usd(Math.round(Number(value ?? 0) * 1_000_000), locale);

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.home");
  const [settings, categories, offers, channels, stats, testimonials, faq] = await Promise.all([
    publicApi<PublicSettings>("/settings", locale),
    publicApi<PublicCategories>("/categories", locale),
    publicApi<PublicOffers>("/offers", locale, 300),
    publicApi<PublicChannels>("/payout-channels", locale),
    publicApi<Stats>("/stats", locale, 600),
    publicApi<PublicTestimonials>("/testimonials", locale, 900),
    publicApi<Faq>("/faq", locale),
  ]);
  const values = settings?.values ?? {};
  const userBps = Number(values["rewards.userBps"] ?? 6500);
  const reserveBps = Number(values["rewards.reserveBps"] ?? 1000);
  const referralOpen = settings?.flags.referral ?? false;
  const featured = (faq ?? []).filter((item) => item.featured).slice(0, 6);
  const steps = ["1", "2", "3", "4"] as const;
  const commitments: { key: "free" | "history" | "rules" | "support" | "data"; href?: PublicPath }[] = [
    { key: "free" },
    { key: "history" },
    { key: "rules", href: "/rewards-policy" },
    { key: "support", href: "/help" },
    { key: "data", href: "/privacy" },
  ];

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
      <RevealOnScroll />

      {/* La classe « dark » bascule les jetons dans le bandeau : vert et ambre y gardent leur contraste en thème clair. */}
      <section className="dark bg-night text-night-ink">
        <div className="grid site-container grid-cols-[minmax(0,1fr)] gap-12 pb-16 pt-14 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-20 lg:pb-24 lg:pt-20">
          <div>
            <h1 className="animate-rise text-[2.2rem] font-extrabold min-[400px]:text-[2.6rem] leading-[1.04] tracking-[-0.03em] sm:text-6xl">
              {t.rich("title", { mark: (chunks) => <span className="text-highlight">{chunks}</span> })}
            </h1>
            <p className="animate-rise stagger-1 mt-6 max-w-xl text-[17px] leading-relaxed text-night-muted">{t("lead")}</p>
            <div className="animate-rise stagger-2 mt-9 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <Link href="/signup">
                  {t("cta")}
                  <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="ghost" className="text-night-ink hover:bg-night-2 hover:text-night-ink">
                <Link href="/missions">{t("secondary")}</Link>
              </Button>
            </div>
            <p className="animate-rise stagger-3 mt-6 text-[13px] text-night-muted">{t("free")}</p>
          </div>
          <MemberPreview locale={locale} />
        </div>
      </section>

      <Advantages />

      <Section reveal title={t("missions.title")} lead={t("missions.lead")}>
        <ul className="border-t border-line">
          {(categories ?? []).map((category, index) => {
            const Icon = CATEGORY_ICONS[category.code] ?? CATEGORY_ICONS.MICROTASK;
            return (
              <li key={category.code} className={`animate-fade ${stagger(Math.min(index + 1, 6))} flex items-center gap-4 border-b border-line py-4`}>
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
      </Section>

      {/* Pas de vitrine vide : sans mission active, la liste des catégories suffit. */}
      {offers?.length ? (
        <Section reveal title={t("available.title")} lead={t("available.lead")}>
          <OfferPreview offers={offers} categories={categories} locale={locale} />
          <MoreLink href="/missions">{t("available.all")}</MoreLink>
        </Section>
      ) : null}

      <section data-reveal="" className="border-b border-line">
        <div className="site-container py-14 lg:py-20">
          <h2 className="animate-rise text-2xl font-bold text-ink sm:text-[1.75rem]">{t("steps.title")}</h2>
          {/* Le filet qui se remplit relie les quatre étapes : c'est le parcours, lu de gauche à droite. */}
          <div className="mt-10 hidden h-0.5 bg-line lg:block" aria-hidden="true">
            <div className="animate-fill h-full bg-accent" />
          </div>
          <ol className="mt-10 grid gap-px overflow-hidden border-y border-line bg-line sm:grid-cols-2 lg:mt-0 lg:grid-cols-4 lg:border-t-0">
            {steps.map((step, index) => (
              <li key={step} className={`animate-rise ${stagger(index + 1)} bg-canvas py-6 sm:px-6 sm:first:pl-0 lg:py-8`}>
                <span className="tabular font-display text-sm font-semibold text-accent">{String(index + 1).padStart(2, "0")}</span>
                <h3 className="mt-3 text-[17px] font-semibold text-ink">{t(`steps.items.${step}.title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{t(`steps.items.${step}.body`)}</p>
              </li>
            ))}
          </ol>

          <h3 className="animate-rise mt-14 text-lg font-semibold text-ink">{t("rewards.title")}</h3>
          <p className="animate-rise mt-2 max-w-2xl text-[15px] leading-relaxed text-muted">{t("rewards.lead")}</p>
          {/* Le parcours d'une récompense : les deux premiers états se suivent, le troisième est l'issue possible. */}
          <ol className="mt-8 grid gap-8 sm:grid-cols-3 sm:gap-0">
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
          <MoreLink href="/how-it-works">{t("steps.more")}</MoreLink>
        </div>
      </section>

      <Section reveal title={t("payouts.title")} lead={t("payouts.lead")}>
        <ChannelTable channels={channels} locale={locale} />
        <MoreLink href="/payouts">{t("payouts.all")}</MoreLink>
      </Section>

      {/* Pas de section vide : les chiffres n'apparaissent qu'une fois l'activité suffisante. */}
      {stats?.stats ? (
        <Section reveal title={t("stats.title")} lead={t("stats.note")}>
          <>
            <dl className="grid gap-8 sm:grid-cols-3">
              {[
                { value: number(stats.stats.members, locale), label: t("stats.members") },
                { value: number(stats.stats.missionsPaid, locale), label: t("stats.missions") },
                { value: usd(stats.stats.withdrawnMicros, locale), label: t("stats.withdrawn") },
              ].map((item, index) => (
                <div key={item.label} className={`animate-rise ${stagger(index + 1)} border-t border-line pt-4`}>
                  <dd className="tabular font-display text-4xl font-bold tracking-tight text-ink">{item.value}</dd>
                  <dt className="mt-1 text-sm text-muted">{item.label}</dt>
                </div>
              ))}
            </dl>
            <p className="mt-6 text-[13px] text-muted">{t("stats.since", { date: date(stats.stats.since, locale, "day") })}</p>
          </>
        </Section>
      ) : null}

      {/* Le programme peut être fermé depuis l'administration : la section disparaît avec lui. */}
      {referralOpen ? (
        <Section reveal title={t("referral.title")} className="bg-surface">
          <div className="max-w-2xl">
            <p className="text-[17px] leading-relaxed text-ink">
              {values["referral.mode"] === "FIXED"
                ? t("referral.fixed", { amount: dollars(values["referral.fixed"], locale) })
                : t("referral.percent", { percent: percent(Number(values["referral.percentBps"] ?? 0), locale), days: Number(values["referral.durationDays"] ?? 0) })}
            </p>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              {t("referral.qualify", { missions: Number(values["referral.minMissions"] ?? 0), amount: dollars(values["referral.minEarned"], locale) })}
            </p>
            <Button asChild variant="secondary" className="mt-7">
              <Link href="/referral">
                {t("referral.cta")}
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </Section>
      ) : null}

      <Section reveal title={t("trust.title")} lead={t("trust.lead")}>
        <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] xl:gap-14">
          <ul className="border-t border-line">
            {commitments.map(({ key, href }, index) => (
              <li key={key} className={`animate-fade ${stagger(index + 1)} border-b border-line py-4`}>
                <p className="font-medium text-ink">{t(`trust.items.${key}.title`)}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  {t(`trust.items.${key}.body`)}
                  {href && (key === "rules" || key === "support" || key === "data") ? (
                    <>
                      {" "}
                      <Link href={href} className="text-accent underline-offset-4 hover:underline">
                        {t(`trust.items.${key}.link`)}
                      </Link>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
          <DollarSplit userBps={userBps} reserveBps={reserveBps} locale={locale} />
        </div>
      </Section>

      {testimonials?.length ? (
        <Section reveal title={t("testimonials.title")} lead={t("testimonials.note")}>
          <div className="grid gap-8 sm:grid-cols-2">
            {testimonials.slice(0, 4).map((item, index) => (
              <figure key={item.id} className={`animate-rise ${stagger(index + 1)} border-t border-line pt-5`}>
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
        <Section reveal title={t("faq.title")}>
          <div className="border-t border-line">
            {featured.map((item) => (
              <details key={item.id} className="group border-b border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <span className="text-lg leading-none text-muted transition-transform duration-200 group-open:rotate-45" aria-hidden="true">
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

      <section data-reveal="" className="dark bg-night text-night-ink">
        <div className="flex site-container flex-col items-start gap-6 py-16 lg:flex-row lg:items-center lg:justify-between lg:py-20">
          <div className="animate-rise">
            <h2 className="text-2xl font-bold text-night-ink sm:text-3xl">{t("final.title")}</h2>
            <p className="mt-2 max-w-xl text-[15px] text-night-muted">{t("final.body")}</p>
          </div>
          <Button asChild size="lg" className="animate-rise stagger-1">
            <Link href="/signup">
              {t("final.cta")}
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}

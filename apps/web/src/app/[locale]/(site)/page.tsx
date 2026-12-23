import { Button, stagger } from "@taskora/ui";
import { ArrowRight, Quote } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CategoryArt } from "@/components/art";
import { CATEGORY_ICONS, MoreLink, Section } from "@/components/site/blocks";
import { Advantages, CategoryGrid, offerCards, StepIllustration } from "@/components/site/home";
import { MissionExplorer } from "@/components/site/mission-explorer";
import { PayoutEstimator } from "@/components/site/payout-estimator";
import { Parallax } from "@/components/site/parallax";
import { HeroDemo } from "@/components/site/hero-demo";
import { MissionsEmpty } from "@/components/missions-empty";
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

/*
 * Vignettes de types de missions qui flottent autour de la démonstration du
 * bandeau : elles disent la variété des missions sans chiffre ni promesse.
 * Décalages négatifs : les trois ne montent et ne descendent pas ensemble.
 */
const FLOATERS = [
  { code: "SURVEY", place: "-left-9 -top-8", delay: "-1.5s" },
  { code: "MICROTASK", place: "-left-12 bottom-10", delay: "-4.2s" },
  { code: "VIDEO", place: "-bottom-10 right-12", delay: "-2.8s" },
] as const;

/* Parcours des quatre étapes : chaque repère s'allume, puis le rail file vers le suivant. */
const JOURNEY_START = 250;
const JOURNEY_STEP = 320;

/**
 * Accueil public : une page courte. Chaque section n'apparaît que si elle a
 * quelque chose de réel à montrer (missions, moyens de retrait, chiffres,
 * parrainage) ; le détail vit sur les pages dédiées.
 */
export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, tShared] = await Promise.all([getTranslations("site.home"), getTranslations("site.payoutsShared")]);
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
  const referralOpen = settings?.flags.referral ?? false;
  const featured = (faq ?? []).filter((item) => item.featured).slice(0, 5);
  const activeTotal = (categories ?? []).reduce((sum, category) => sum + category.activeOffers, 0);
  const steps = ["1", "2", "3", "4"] as const;
  const cards = offers?.length ? await offerCards({ offers, categories, locale }) : [];
  const categoryOptions = (categories ?? []).map((category) => {
    const Icon = CATEGORY_ICONS[category.code] ?? CATEGORY_ICONS.MICROTASK;
    return { code: category.code, label: locale === "fr" ? category.nameFr : category.nameEn, icon: <Icon /> };
  });
  const commitments: { key: "history" | "rules" | "support" | "data"; href: PublicPath }[] = [
    { key: "history", href: "/how-it-works" },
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

      {/* La classe « dark » bascule les jetons dans le bandeau : vert et ambre y gardent leur contraste en thème clair. */}
      <section
        className="dark relative overflow-hidden bg-night text-night-ink"
        // Halo de marque derrière la démonstration : bleu puis ambre, très diffus, sur toute la largeur du bandeau.
        style={{ backgroundImage: "radial-gradient(38% 65% at 76% 40%, color-mix(in oklab, var(--accent) 24%, transparent), transparent 72%), radial-gradient(28% 45% at 58% 95%, color-mix(in oklab, var(--highlight) 12%, transparent), transparent 72%)" }}
      >
        <div className="relative grid site-container grid-cols-[minmax(0,1fr)] gap-12 pb-14 pt-14 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center lg:gap-20 lg:pb-20 lg:pt-20">
          <div>
            <h1 className="animate-rise text-[2.2rem] font-extrabold leading-[1.04] tracking-[-0.03em] min-[400px]:text-[2.6rem] sm:text-6xl">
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
          <div className="relative">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden lg:block">
              {FLOATERS.map(({ code, place, delay }) => (
                <span key={code} className={`animate-fade stagger-4 absolute ${place}`}>
                  <span className="animate-drift block" style={{ animationDelay: delay }}>
                    <CategoryArt code={code} square className="size-16 rounded-lg border border-night-2 shadow-lg shadow-black/30" />
                  </span>
                </span>
              ))}
            </div>
            <HeroDemo />
          </div>
        </div>
        <Advantages />
      </section>

      {/* Types de missions et vitrine en une seule section : sans mission active, un seul état vide illustré. */}
      <section data-reveal="" suppressHydrationWarning className="border-b border-line">
        <div className="site-container py-14 lg:py-20">
          <div className="animate-rise flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.25rem]">{t("missions.title")}</h2>
              <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted">{t("missions.lead")}</p>
            </div>
            {offers?.length ? <MoreLink href="/missions">{t("available.all")}</MoreLink> : null}
          </div>
          {cards.length ? (
            <div className="animate-rise stagger-1 mt-10">
              <MissionExplorer cards={cards} options={categoryOptions} label={t("missions.filter")} allLabel={t("missions.all")} />
            </div>
          ) : activeTotal === 0 ? (
            <MissionsEmpty
              className="mt-10"
              title={t("missions.emptyTitle")}
              body={t("missions.emptyBody")}
              action={
                <Button asChild>
                  <Link href="/signup">
                    {t("cta")}
                    <ArrowRight />
                  </Link>
                </Button>
              }
            />
          ) : null}
          {/* Avec des missions, le filtre par type tient lieu de liste des types ; sans elles, les scènes illustrées les présentent. */}
          {categories?.length && !cards.length ? (
            <div className="mt-12">
              <h3 className="animate-rise text-lg font-semibold text-ink">{t("missions.types")}</h3>
              <div className="mt-5">
                <CategoryGrid categories={categories} locale={locale} />
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Le parcours passe sur fond nuit : il rompt la suite de sections claires et se lit comme un trajet. */}
      <section
        data-reveal=""
        suppressHydrationWarning
        className="dark relative overflow-hidden bg-night text-night-ink"
        style={{ backgroundImage: "radial-gradient(40% 70% at 8% 0%, color-mix(in oklab, var(--accent) 18%, transparent), transparent 70%), radial-gradient(30% 60% at 96% 100%, color-mix(in oklab, var(--gain) 10%, transparent), transparent 70%)" }}
      >
        <div className="site-container py-14 lg:py-20">
          <h2 className="animate-rise text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.25rem]">{t("steps.title")}</h2>
          <ol className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step} className={`animate-rise ${stagger(index + 1)}`}>
                {/* Repère de l'étape et rail vers la suivante : le rang se lit déjà dans la liste ordonnée. */}
                <div className="mb-6 flex items-center" aria-hidden="true">
                  <span className="tabular relative flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong text-[13px] font-semibold text-muted">
                    {String(index + 1).padStart(2, "0")}
                    <span className="animate-fade absolute -inset-px flex items-center justify-center rounded-full bg-accent-solid text-accent-ink" style={{ animationDelay: `${JOURNEY_START + index * JOURNEY_STEP}ms` }}>
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </span>
                  {index < steps.length - 1 ? (
                    <span className="relative ml-3 hidden h-px flex-1 bg-line-strong lg:-mr-8 lg:block">
                      <span className="animate-fill absolute inset-0 bg-accent" style={{ animationDelay: `${JOURNEY_START + index * JOURNEY_STEP + 60}ms`, animationDuration: `${JOURNEY_STEP}ms` }} />
                    </span>
                  ) : null}
                </div>
                {/* Profondeur alternée d'une étape à l'autre : les images ne glissent pas d'un bloc. */}
                <Parallax depth={index % 2 ? 6 : 10}>
                  <StepIllustration step={step} locale={locale} />
                </Parallax>
                <h3 className="mt-5 text-[17px] font-semibold text-ink">{t(`steps.items.${step}.title`)}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{t(`steps.items.${step}.body`)}</p>
              </li>
            ))}
          </ol>

          {/* Suivi d'une récompense : une ligne, pas une section de plus. */}
          <div className="animate-rise mt-14 border-t border-line pt-8">
            <h3 className="text-lg font-semibold text-ink">{t("rewards.title")}</h3>
            <dl className="mt-5 grid gap-6 sm:grid-cols-3">
              {(
                [
                  ["pending", "bg-warn"],
                  ["available", "bg-gain"],
                  ["refused", "bg-danger"],
                ] as const
              ).map(([key, dot]) => (
                <div key={key}>
                  <dt className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                    <span className={`size-2 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
                    {t(`rewards.${key}.title`)}
                  </dt>
                  <dd className="mt-1.5 text-sm leading-relaxed text-muted">{t(`rewards.${key}.body`)}</dd>
                </div>
              ))}
            </dl>
          </div>
          <MoreLink href="/how-it-works">{t("steps.more")}</MoreLink>
        </div>
      </section>

      {/* Seuls les moyens réellement ouverts sont montrés : sans eux, la section n'existe pas encore. */}
      {channels?.length ? (
        <Section title={t("payouts.title")} lead={t("payouts.lead")}>
          <PayoutEstimator
            locale={locale}
            channels={channels.map((channel) => ({
              code: channel.code,
              name: locale === "fr" ? channel.nameFr : channel.nameEn,
              detail: channel.network ? tShared("network", { network: channel.network }) : null,
              minMicros: String(channel.minMicros),
              maxMicros: channel.maxMicros ? String(channel.maxMicros) : null,
              feeFixedMicros: String(channel.feeFixedMicros),
              feeBps: channel.feeBps,
              minLabel: tShared("minimum", { amount: usd(channel.minMicros, locale) }),
              etaLabel: tShared("etaValue", { hours: channel.etaHours }),
            }))}
            labels={{
              title: t("payouts.estimator.title"),
              choose: t("payouts.estimator.choose"),
              amount: t("payouts.estimator.amount"),
              requested: t("payouts.estimator.requested"),
              fee: t("payouts.estimator.fee"),
              net: t("payouts.estimator.net"),
              eta: tShared("eta"),
              // Gabarit complété par le calculateur avec le maximum du moyen choisi.
              above: t("payouts.estimator.above", { amount: "{amount}" }),
              note: t("payouts.estimator.note"),
            }}
          />
          <MoreLink href="/payouts">{t("payouts.all")}</MoreLink>
        </Section>
      ) : null}

      {/* Pas de section vide : les chiffres n'apparaissent qu'une fois l'activité suffisante. */}
      {stats?.stats ? (
        <Section title={t("stats.title")} lead={t("stats.note")}>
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

      <Section title={t("trust.title")} lead={t("trust.lead")}>
        <dl className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
          {commitments.map(({ key, href }, index) => (
            <div key={key} className={`animate-fade ${stagger(index + 1)}`}>
              <dt className="font-semibold text-ink">{t(`trust.items.${key}.title`)}</dt>
              <dd className="mt-1.5 text-sm leading-relaxed text-muted">
                {t(`trust.items.${key}.body`)}{" "}
                <Link href={href} className="text-accent underline-offset-4 hover:underline">
                  {t(`trust.items.${key}.link`)}
                </Link>
              </dd>
            </div>
          ))}
        </dl>
      </Section>

      {/* Le programme peut être fermé depuis l'administration : le bandeau disparaît avec lui. */}
      {referralOpen ? (
        <section data-reveal="" suppressHydrationWarning className="border-b border-line bg-surface">
          <div className="grid site-container gap-6 py-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-16">
            <div className="animate-rise max-w-3xl">
              <h2 className="text-2xl font-bold tracking-[-0.02em] text-ink sm:text-[1.75rem]">{t("referral.title")}</h2>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
                {values["referral.mode"] === "FIXED"
                  ? t("referral.fixed", { amount: dollars(values["referral.fixed"], locale) })
                  : t("referral.percent", { percent: percent(Number(values["referral.percentBps"] ?? 0), locale), days: Number(values["referral.durationDays"] ?? 0) })}
              </p>
            </div>
            <Button asChild variant="secondary" className="animate-rise stagger-1 justify-self-start">
              <Link href="/referral">
                {t("referral.cta")}
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </section>
      ) : null}

      {testimonials?.length ? (
        <Section title={t("testimonials.title")} lead={t("testimonials.note")}>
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
        <Section title={t("faq.title")}>
          <div className="border-t border-line">
            {featured.map((item) => (
              <details key={item.id} className="group border-b border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <span className="text-lg leading-none text-muted transition-transform duration-(--motion-disclosure) ease-(--ease-out-soft) group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="pb-5 pr-8 text-[15px] leading-relaxed text-ink-2">{item.answer}</p>
              </details>
            ))}
          </div>
          <MoreLink href="/faq">{t("faq.all")}</MoreLink>
        </Section>
      ) : null}

      <section
        data-reveal=""
        suppressHydrationWarning
        className="dark bg-night text-night-ink"
        style={{ backgroundImage: "radial-gradient(35% 90% at 85% 50%, color-mix(in oklab, var(--accent) 22%, transparent), transparent 72%)" }}
      >
        <div className="flex site-container flex-col items-start gap-6 py-16 lg:flex-row lg:items-center lg:justify-between lg:py-20">
          <div className="animate-rise">
            <h2 className="text-[1.75rem] font-bold tracking-[-0.02em] text-night-ink sm:text-[2.25rem]">{t("final.title")}</h2>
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

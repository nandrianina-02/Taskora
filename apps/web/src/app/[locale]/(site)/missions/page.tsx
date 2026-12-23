import { Button } from "@taskora/ui";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CATEGORY_ICONS, PageIntro, Section } from "@/components/site/blocks";
import { CategoryGuide } from "@/components/site/category-guide";
import { offerCards } from "@/components/site/home";
import { MissionExplorer } from "@/components/site/mission-explorer";
import { MissionsEmpty } from "@/components/missions-empty";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { PublicCategories, PublicOffers } from "@/lib/api-types";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.missionsPage" });
  return pageMetadata(locale, "/missions", t("title"), t("description"));
}

/**
 * Page Missions publique : ce qu'un visiteur peut faire sur Taskora avant
 * de s'inscrire. Les missions actives d'abord, quand il y en a ; puis le
 * guide des types, qui dit pour chacun ce qui est demandé et à quoi tient la
 * validation. Catalogue vide ou non, la page a donc toujours de quoi être lue.
 */
export default async function MissionsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site");
  const [categories, offers] = await Promise.all([
    publicApi<PublicCategories>("/categories", locale, 120),
    publicApi<PublicOffers>("/offers?limit=24", locale, 300),
  ]);
  const list = categories ?? [];
  const total = list.reduce((sum, category) => sum + category.activeOffers, 0);
  const cards = offers?.length ? await offerCards({ offers, categories, locale }) : [];
  const options = list.map((category) => {
    const Icon = CATEGORY_ICONS[category.code] ?? CATEGORY_ICONS.MICROTASK;
    return { code: category.code, label: locale === "fr" ? category.nameFr : category.nameEn, icon: <Icon /> };
  });

  return (
    <>
      <PageIntro title={t("missionsPage.title")} lead={t("missionsPage.lead")}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <Button asChild size="lg">
            <Link href="/signup">
              {t("missionsPage.cta")}
              <ArrowRight />
            </Link>
          </Button>
          {total > 0 ? (
            <p className="tabular inline-flex items-center gap-2 text-sm text-ink-2">
              <span className="size-2 rounded-full bg-gain" aria-hidden="true" />
              {t("missionsPage.live", { count: total })}
            </p>
          ) : null}
        </div>
        {/* Sommaire des types : on saute au détail de celui qui intéresse. */}
        {list.length ? (
          <nav aria-label={t("missionsPage.guide.title")} className="mt-10 flex flex-wrap gap-2">
            {list.map((category) => {
              const Icon = CATEGORY_ICONS[category.code] ?? CATEGORY_ICONS.MICROTASK;
              return (
                <a
                  key={category.code}
                  href={`#type-${category.code.toLowerCase()}`}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-line px-3 text-[13px] text-ink-2 transition-colors duration-(--motion-control) hover:border-line-strong hover:text-ink"
                >
                  <Icon className="size-4 text-muted" aria-hidden="true" />
                  {locale === "fr" ? category.nameFr : category.nameEn}
                  {category.activeOffers > 0 ? <span className="tabular text-xs text-muted">{category.activeOffers}</span> : null}
                </a>
              );
            })}
          </nav>
        ) : null}
      </PageIntro>

      {cards.length ? (
        <section data-reveal="" suppressHydrationWarning className="border-b border-line">
          <div className="site-container py-14 lg:py-16">
            <div className="animate-rise">
              <h2 className="text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.25rem]">{t("missionsPage.current.title")}</h2>
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{t("missionsPage.current.lead")}</p>
            </div>
            <div className="animate-rise stagger-1 mt-8">
              <MissionExplorer cards={cards} options={options} label={t("home.missions.filter")} allLabel={t("home.missions.all")} />
            </div>
          </div>
        </section>
      ) : null}

      <section data-reveal="" suppressHydrationWarning className="border-b border-line">
        <div className="site-container py-14 lg:py-16">
          <div className="animate-rise">
            <h2 className="text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.25rem]">{t("missionsPage.guide.title")}</h2>
            <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">{t("missionsPage.guide.lead")}</p>
          </div>
          {/* Catalogue vide : un seul état, au-dessus du guide, qui reste lisible. */}
          {total === 0 ? (
            <MissionsEmpty
              className="mt-8"
              title={t("home.missions.emptyTitle")}
              body={t("home.missions.emptyBody")}
              action={
                <Button asChild>
                  <Link href="/signup">
                    {t("home.cta")}
                    <ArrowRight />
                  </Link>
                </Button>
              }
            />
          ) : null}
          <div className="mt-8">
            <CategoryGuide categories={list} locale={locale} />
          </div>
        </div>
      </section>

      <Section title={t("missionsPage.rules.title")} lead={t("missionsPage.country")}>
        <ol className="border-t border-line">
          {(["1", "2", "3"] as const).map((key) => (
            <li key={key} className="flex gap-4 border-b border-line py-4 text-[15px] text-ink-2">
              <span className="tabular w-6 shrink-0 font-semibold text-ink">{key}</span>
              {t(`missionsPage.rules.items.${key}`)}
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}

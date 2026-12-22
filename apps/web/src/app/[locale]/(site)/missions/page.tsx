import { Button, stagger } from "@taskora/ui";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CATEGORY_ICONS, PageIntro, Section } from "@/components/site/blocks";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { PublicCategories } from "@/lib/api-types";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.missionsPage" });
  return pageMetadata(locale, "/missions", t("title"), t("description"));
}

export default async function MissionsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site");
  const categories = await publicApi<PublicCategories>("/categories", locale, 120);
  return (
    <>
      <PageIntro title={t("missionsPage.title")} lead={t("missionsPage.lead")}>
        <Button asChild size="lg">
          <Link href="/signup">
            {t("missionsPage.cta")}
            <ArrowRight />
          </Link>
        </Button>
      </PageIntro>
      <section className="border-b border-line">
        <div className="site-container py-12">
          {/* Un seul message quand le catalogue est vide, plutôt qu'un « aucune mission » par catégorie. */}
          <p className="text-[15px] text-ink-2">{(categories ?? []).some((category) => category.activeOffers > 0) ? t("missionsPage.country") : t("missionsPage.empty")}</p>
          <ul className="mt-8 grid gap-px border-y border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {(categories ?? []).map((category, index) => {
              const Icon = CATEGORY_ICONS[category.code] ?? CATEGORY_ICONS.MICROTASK;
              return (
                <li key={category.code} className={`animate-rise ${stagger(index + 1)} flex flex-col gap-3 bg-canvas py-7 sm:px-6`}>
                  <Icon className="size-5 text-ink-2" aria-hidden="true" />
                  <h2 className="font-sans text-[17px] font-semibold tracking-normal text-ink">{locale === "fr" ? category.nameFr : category.nameEn}</h2>
                  <p className="text-sm leading-relaxed text-muted">{locale === "fr" ? category.descriptionFr : category.descriptionEn}</p>
                  {category.activeOffers > 0 ? <p className="tabular mt-auto text-sm font-medium text-ink">{t("home.missions.count", { count: category.activeOffers })}</p> : null}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      <Section title={t("missionsPage.rules.title")}>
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

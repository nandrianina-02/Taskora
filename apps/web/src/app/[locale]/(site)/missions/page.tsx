import { Button } from "@taskora/ui";
import { ArrowRight } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro, Section } from "@/components/site/blocks";
import { CategoryGrid } from "@/components/site/home";
import { MissionsEmpty } from "@/components/missions-empty";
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
          {/* Un seul état vide illustré quand le catalogue est vide, plutôt qu'un « aucune mission » par catégorie. */}
          {(categories ?? []).some((category) => category.activeOffers > 0) ? (
            <p className="text-[15px] text-ink-2">{t("missionsPage.country")}</p>
          ) : (
            <MissionsEmpty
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
          )}
          <div className="mt-10">
            <CategoryGrid categories={categories ?? []} locale={locale} />
          </div>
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

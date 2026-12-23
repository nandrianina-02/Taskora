import { stagger } from "@taskora/ui";
import { getTranslations } from "next-intl/server";
import { CategoryArt } from "@/components/art";
import type { PublicCategories } from "@/lib/api-types";

/** Types décrits par le guide ; un type ajouté depuis l'administration sans texte garde sa seule description. */
const GUIDED = ["SURVEY", "APP_GAME", "SPONSORED", "VISIT", "VIDEO", "MICROTASK"] as const;
type Guided = (typeof GUIDED)[number];
const isGuided = (code: string): code is Guided => (GUIDED as readonly string[]).includes(code);

/**
 * Guide des types de missions. Une grille de vignettes disait le nom de
 * chaque type ; un visiteur qui hésite à s'inscrire veut savoir ce qu'on lui
 * demandera et à quoi tient la validation. Le guide le dit type par type,
 * avec le nombre de missions actives lu en direct : rien n'y est promis,
 * surtout pas un montant.
 */
export async function CategoryGuide({ categories, locale }: { categories: PublicCategories; locale: string }) {
  const t = await getTranslations("site.missionsPage.guide");
  return (
    <ul className="border-t border-line">
      {categories.map((category, index) => {
        const name = locale === "fr" ? category.nameFr : category.nameEn;
        const description = locale === "fr" ? category.descriptionFr : category.descriptionEn;
        return (
          <li
            key={category.code}
            id={`type-${category.code.toLowerCase()}`}
            className={`animate-rise ${stagger(Math.min(index + 1, 6))} grid scroll-mt-24 gap-5 border-b border-line py-7 sm:grid-cols-[148px_minmax(0,1fr)] sm:gap-8 lg:grid-cols-[180px_minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-10`}
          >
            <CategoryArt code={category.code} className="h-24 rounded-md border border-line sm:h-[104px] lg:h-28" />
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-ink">{name}</h3>
              {description ? <p className="mt-1.5 text-sm leading-relaxed text-muted">{description}</p> : null}
              <p className="tabular mt-3 inline-flex items-center gap-2 text-[13px] font-medium text-ink-2">
                <span className={`size-1.5 rounded-full ${category.activeOffers > 0 ? "bg-gain" : "bg-line-strong"}`} aria-hidden="true" />
                {category.activeOffers > 0 ? t("active", { count: category.activeOffers }) : t("soon")}
              </p>
            </div>
            {isGuided(category.code) ? (
              <dl className="grid gap-4 text-sm sm:col-span-2 sm:grid-cols-2 lg:col-span-1 lg:grid-cols-1">
                <div>
                  <dt className="font-medium text-ink">{t("asked")}</dt>
                  <dd className="mt-1 leading-relaxed text-ink-2">{t(`types.${category.code}.asked`)}</dd>
                </div>
                <div>
                  <dt className="font-medium text-ink">{t("validated")}</dt>
                  <dd className="mt-1 leading-relaxed text-ink-2">{t(`types.${category.code}.validated`)}</dd>
                </div>
              </dl>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

import { stagger } from "@taskora/ui";
import { ArrowRight, Check, Globe, ListChecks, UserRoundCheck, Wallet } from "lucide-react";
import { CategoryArt } from "@/components/art";
import { MissionCard } from "@/components/mission-card";
import { getTranslations } from "next-intl/server";
import type { PublicCategories, PublicOffers } from "@/lib/api-types";
import { countryLabel, usd } from "@/lib/format";

/** Quatre faits, posés juste sous le bandeau : ce qu'on obtient en s'inscrivant. */
export async function Advantages() {
  const t = await getTranslations("site.home.advantages");
  const items = [
    { key: "free", icon: UserRoundCheck },
    { key: "variety", icon: ListChecks },
    { key: "tracking", icon: Wallet },
    { key: "international", icon: Globe },
  ] as const;
  return (
    <section className="border-b border-line">
      <h2 className="sr-only">{t("title")}</h2>
      {/* Le gris des filets ne vient que de la grille : il ne déborde pas dans les marges. */}
      <div className="site-container">
        <ul className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ key, icon: Icon }, index) => (
          <li key={key} className={`animate-rise ${stagger(index + 1)} bg-canvas py-7 sm:px-6 sm:odd:pl-0 lg:py-9 lg:odd:pl-6 lg:first:pl-0`}>
            <p className="flex items-center gap-2.5 text-[15px] font-semibold text-ink">
              <Icon className="size-4 shrink-0 text-ink-2" aria-hidden="true" />
              {t(`items.${key}.title`)}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted">{t(`items.${key}.body`)}</p>
          </li>
        ))}
        </ul>
      </div>
    </section>
  );
}

/** Où la mission est ouverte : le visiteur n'a pas encore de pays, on le lui dit. */
function availability(countries: string[], locale: string, labels: { everywhere: string; many: (count: number) => string }) {
  if (countries.includes("*")) return labels.everywhere;
  if (countries.length <= 2) return countries.map((code) => countryLabel(code, locale)).join(", ");
  return labels.many(countries.length);
}

/**
 * Les types de missions en cartes illustrées : chaque catégorie a sa scène
 * et sa couleur. Le compteur n'apparaît que s'il y a des missions actives.
 */
export async function CategoryGrid({ categories, locale, compact = false }: { categories: PublicCategories; locale: string; compact?: boolean }) {
  const t = await getTranslations("site.home.missions");
  // Sous une vitrine de missions, les mêmes scènes en grand feraient doublon : une rangée de vignettes suffit.
  if (compact) {
    return (
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {categories.map((category, index) => (
          <li key={category.code} className={`animate-fade ${stagger(Math.min(index + 1, 6))} flex items-center gap-3 rounded-lg border border-line bg-card p-2.5`}>
            <CategoryArt code={category.code} square className="size-11 shrink-0 rounded-md" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{locale === "fr" ? category.nameFr : category.nameEn}</p>
              {category.activeOffers > 0 ? <p className="tabular text-xs text-muted">{t("count", { count: category.activeOffers })}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
      {categories.map((category, index) => (
        <li key={category.code} className={`animate-rise ${stagger(Math.min(index + 1, 6))} group overflow-hidden rounded-lg border border-line bg-card transition-[border-color,transform] duration-(--motion-control) hover:-translate-y-0.5 hover:border-line-strong`}>
          {/* Au survol, la scène se rapproche à peine : la carte répond sans sauter. */}
          <CategoryArt code={category.code} className="h-24 transition-transform duration-(--motion-section) ease-(--ease-out-soft) group-hover:scale-[1.04] sm:h-28" />
          <div className="p-3.5 sm:p-4">
            <p className="text-[15px] font-semibold text-ink">{locale === "fr" ? category.nameFr : category.nameEn}</p>
            <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted">{locale === "fr" ? category.descriptionFr : category.descriptionEn}</p>
            {category.activeOffers > 0 ? <p className="tabular mt-2 text-xs font-semibold text-accent">{t("count", { count: category.activeOffers })}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Quelques missions réellement actives, en cartes. Le lien mène à la fiche
 * dans l'espace membre : un visiteur passe d'abord par la connexion.
 */
export async function OfferShowcase({ offers, categories, locale }: { offers: PublicOffers; categories: PublicCategories | null; locale: string }) {
  const t = await getTranslations("site.home.available");
  const names = new Map((categories ?? []).map((category) => [category.code, locale === "fr" ? category.nameFr : category.nameEn]));
  const labels = { everywhere: t("everywhere"), many: (count: number) => t("countries", { count }) };
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {offers.map((offer, index) => (
        <li key={offer.id} className={`animate-rise ${stagger(Math.min(index + 1, 6))}`}>
          <MissionCard
            href={`/${locale}/app/missions/${offer.id}`}
            code={offer.category}
            category={names.get(offer.category) ?? offer.category}
            title={offer.title}
            reward={usd(offer.rewardMicros, locale)}
            action={t("open")}
            minutes={offer.estimatedMinutes ? t("minutes", { count: offer.estimatedMinutes }) : null}
            condition={offer.requirements || null}
            partner={offer.partner.internal ? null : offer.partner.name}
            variable={[offer.variableReward ? t("variable") : null, availability(offer.countries, locale, labels)].filter(Boolean).join(" · ")}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * Illustrations des quatre étapes : des fragments de l'interface réelle
 * (champ, ligne de mission, statut, portefeuille), dessinés avec les jetons
 * du thème pour suivre le mode clair et sombre. Elles montrent l'étape au
 * lieu de la décorer ; les lecteurs d'écran s'appuient sur le texte voisin.
 */
export async function StepIllustration({ step, locale }: { step: "1" | "2" | "3" | "4"; locale: string }) {
  const t = await getTranslations("site.home.rewards");
  const frame = "relative flex h-36 flex-col justify-center gap-2.5 overflow-hidden rounded-md bg-surface px-5";
  const bar = (width: string, tone = "bg-line-strong") => <span className={`block h-1.5 rounded-full ${tone} ${width}`} />;
  if (step === "1") {
    return (
      <div className={frame} aria-hidden="true">
        {["w-2/3", "w-1/2"].map((width, index) => (
          <div key={width} className="flex h-7 items-center justify-between rounded-[5px] border border-line-strong bg-canvas px-3">
            {bar(width)}
            {index === 0 ? (
              <span className="flex size-4 items-center justify-center rounded-full bg-gain text-canvas">
                <Check className="size-3" strokeWidth={3} />
              </span>
            ) : null}
          </div>
        ))}
        <span className="mt-1 block h-7 w-28 rounded-[5px] bg-accent" />
      </div>
    );
  }
  if (step === "2") {
    return (
      <div className={frame} aria-hidden="true">
        {[0, 1, 2].map((row) => (
          <div key={row} className={`flex h-8 items-center gap-3 rounded-[5px] border bg-canvas px-3 ${row === 1 ? "border-accent ring-1 ring-accent" : "border-line"}`}>
            <span className={`size-3 shrink-0 rounded-[3px] ${row === 1 ? "bg-accent" : "bg-line-strong"}`} />
            <span className="flex-1">{bar(row === 1 ? "w-3/4" : "w-1/2")}</span>
            <span className={`h-2 w-9 rounded-full ${row === 1 ? "bg-highlight" : "bg-line-strong"}`} />
          </div>
        ))}
      </div>
    );
  }
  if (step === "3") {
    return (
      <div className={frame} aria-hidden="true">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-2">
            <span className="size-1.5 rounded-full bg-warn" />
            {t("pending.title")}
          </span>
          <span className="relative h-0.5 flex-1 bg-line">
            <span className="animate-fill absolute inset-0 bg-gain" />
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-medium text-ink-2">
            <span className="size-1.5 rounded-full bg-gain" />
            {t("available.title")}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-3 rounded-[5px] border border-line bg-canvas px-3 py-2">
          <span className="flex-1">{bar("w-2/3")}</span>
          <span className="tabular text-xs font-semibold text-gain">{usd(850_000, locale, { sign: true })}</span>
        </div>
      </div>
    );
  }
  return (
    <div className={frame} aria-hidden="true">
      <div className="flex items-center gap-4">
        <div className="flex-1 rounded-[5px] border border-line bg-canvas px-3 py-2.5">
          {bar("w-1/2")}
          <p className="tabular mt-2 font-display text-lg font-bold leading-none text-ink">{usd(12_400_000, locale)}</p>
        </div>
        <ArrowRight className="size-4 shrink-0 text-accent" />
        <div className="relative flex h-14 w-9 shrink-0 items-center justify-center rounded-[6px] border-2 border-ink-2 bg-canvas">
          <span className="flex size-4 items-center justify-center rounded-full bg-gain text-canvas">
            <Check className="size-3" strokeWidth={3} />
          </span>
        </div>
      </div>
    </div>
  );
}

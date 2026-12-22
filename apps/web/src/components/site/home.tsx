import { stagger } from "@taskora/ui";
import { ArrowRight, Check, Globe, ListChecks, UserRoundCheck, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import type { PublicCategories, PublicOffers } from "@/lib/api-types";
import { countryLabel, usd } from "@/lib/format";

/**
 * Aperçu de l'espace membre dans le bandeau d'accueil. Les montants sont
 * inventés pour l'illustration : la légende le dit en toutes lettres, pour
 * qu'aucun visiteur ne les prenne pour un gain promis (CDC 3.1).
 */
export async function MemberPreview({ locale }: { locale: string }) {
  const t = await getTranslations("site.home.preview");
  const rows = [
    { key: "survey", icon: CATEGORY_ICONS.SURVEY, minutes: 8, reward: 750_000 },
    { key: "app", icon: CATEGORY_ICONS.APP_GAME, minutes: 15, reward: 1_500_000 },
    { key: "task", icon: CATEGORY_ICONS.MICROTASK, minutes: 3, reward: 200_000 },
  ] as const;
  return (
    <figure className="animate-rise stagger-2">
      <div className="border border-night-2 bg-night-card p-6 sm:p-7">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-sm text-night-muted">{t("wallet")}</p>
          <p className="text-xs text-night-muted">{t("pending", { amount: usd(3_200_000, locale) })}</p>
        </div>
        <p className="tabular mt-2 font-display text-4xl font-bold tracking-tight text-night-ink">{usd(24_500_000, locale)}</p>
        <p className="mt-7 border-t border-night-2 pt-4 text-xs font-medium text-night-muted">{t("forYou")}</p>
        <ul className="mt-1 divide-y divide-night-2">
          {rows.map((row, index) => {
            const Icon = row.icon;
            return (
              <li key={row.key} className={`animate-fade ${stagger(index + 3)} flex items-center gap-3 py-3`}>
                <Icon className="size-4 shrink-0 text-night-muted" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-night-ink">{t(`rows.${row.key}.title`)}</p>
                  <p className="text-xs text-night-muted">{t("meta", { category: t(`rows.${row.key}.category`), minutes: row.minutes })}</p>
                </div>
                <span className="tabular text-sm font-semibold text-gain">{usd(row.reward, locale, { sign: true })}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <figcaption className="mt-3 text-xs text-night-muted">{t("caption")}</figcaption>
    </figure>
  );
}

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
 * Quelques missions réellement actives. Le lien mène à la fiche dans l'espace
 * membre : un visiteur passe d'abord par la connexion, puis y revient.
 */
export async function OfferPreview({ offers, categories, locale }: { offers: PublicOffers; categories: PublicCategories | null; locale: string }) {
  const t = await getTranslations("site.home.available");
  const labels = { everywhere: t("everywhere"), many: (count: number) => t("countries", { count }) };
  const names = new Map((categories ?? []).map((category) => [category.code, locale === "fr" ? category.nameFr : category.nameEn]));
  return (
    <ul className="border-t border-line">
      {offers.map((offer, index) => {
        const Icon = CATEGORY_ICONS[offer.category] ?? CATEGORY_ICONS.MICROTASK;
        const meta = [
          names.get(offer.category),
          offer.estimatedMinutes ? t("minutes", { count: offer.estimatedMinutes }) : null,
          availability(offer.countries, locale, labels),
          offer.partner.internal ? null : offer.partner.name,
        ].filter(Boolean);
        return (
          <li key={offer.id} className={`animate-fade ${stagger(Math.min(index + 1, 6))} border-b border-line`}>
            <a href={`/${locale}/app/missions/${offer.id}`} className="group -mx-3 flex items-center gap-4 rounded-md px-3 py-4 transition-colors hover:bg-surface">
              {offer.partner.logoUrl && !offer.partner.internal ? (
                <img src={offer.partner.logoUrl} alt="" className="size-8 shrink-0 rounded-md border border-line object-contain" />
              ) : (
                <Icon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">{offer.title}</p>
                <p className="truncate text-sm text-muted">{meta.join(" · ")}</p>
              </div>
              <div className="text-right">
                <p className="tabular font-display text-lg font-bold leading-none text-highlight">{usd(offer.rewardMicros, locale)}</p>
                {offer.variableReward ? <p className="mt-1 text-[11px] text-muted">{t("variable")}</p> : null}
              </div>
              <span className="hidden items-center gap-1 text-[13px] font-semibold text-accent sm:inline-flex">
                {t("open")}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </a>
          </li>
        );
      })}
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

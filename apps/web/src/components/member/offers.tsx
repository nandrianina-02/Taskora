"use client";

import { Badge, cn, stagger } from "@taskora/ui";
import { ChevronRight, Clock, Star } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import type { OfferList } from "@/lib/api-types";
import { usd } from "@/lib/format";

export type OfferItem = OfferList["items"][number];

/**
 * Missions en liste pleine largeur séparée par des filets : le montant, seul
 * élément en couleur, se lit d'un coup d'œil dans la colonne de droite.
 */
export function OfferRows({ offers, className }: { offers: OfferItem[]; className?: string }) {
  const t = useTranslations("member.missions");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  return (
    <ul className={cn("border-t border-line", className)}>
      {offers.map((offer, index) => {
        const Icon = CATEGORY_ICONS[offer.category] ?? CATEGORY_ICONS.MICROTASK;
        const category = offer.category as Parameters<typeof tCategory>[0];
        return (
          <li key={offer.id} className={cn("animate-rise border-b border-line", stagger(index))}>
            <NextLink href={`/${locale}/app/missions/${offer.id}`} className="group flex items-center gap-4 py-4 pr-1 hover:bg-surface sm:px-2">
              {offer.imageUrl ? (
                // Les visuels viennent des partenaires, sur des domaines variés : pas d'optimisation d'image Next.
                <img src={offer.imageUrl} alt="" width={40} height={40} loading="lazy" className="size-10 shrink-0 rounded-md border border-line object-cover" />
              ) : (
                <Icon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate text-[15px] font-medium text-ink">
                  <span className="truncate">{offer.title}</span>
                  {offer.featured ? <Star className="size-3.5 shrink-0 fill-current text-violet" aria-label={t("featured")} /> : null}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                  <span>{tCategory.has(category) ? tCategory(category) : offer.category}</span>
                  <span>{offer.partner.internal ? t("internal") : t("by", { partner: offer.partner.name })}</span>
                  {offer.estimatedMinutes ? (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3.5" aria-hidden="true" />
                      {t("minutes", { count: offer.estimatedMinutes })}
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="tabular text-[15px] font-semibold text-gain">{usd(offer.rewardMicros, locale)}</p>
                {offer.variableReward ? (
                  <Badge tone="neutral" className="mt-1">
                    {t("variable")}
                  </Badge>
                ) : null}
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </NextLink>
          </li>
        );
      })}
    </ul>
  );
}

"use client";

import { Card, Skeleton, cn, stagger } from "@taskora/ui";
import { ArrowRight, Clock, Star } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import type { OfferList } from "@/lib/api-types";
import { usd } from "@/lib/format";

export type OfferItem = OfferList["items"][number];

/**
 * Visuel d'une mission : l'image fournie par le partenaire, sinon son logo,
 * sinon le pictogramme de la catégorie sur un fond neutre, à la même taille
 * pour que les cartes restent alignées.
 */
function OfferVisual({ offer }: { offer: OfferItem }) {
  const Icon = CATEGORY_ICONS[offer.category] ?? CATEGORY_ICONS.MICROTASK;
  const src = offer.imageUrl ?? offer.partner.logoUrl;
  if (src) {
    // Les visuels viennent des partenaires, sur des domaines variés : pas d'optimisation d'image Next.
    return (
      <img
        src={src}
        alt=""
        width={48}
        height={48}
        loading="lazy"
        className="size-12 shrink-0 rounded-md border border-line bg-surface object-cover"
      />
    );
  }
  return (
    <span
      className="flex size-12 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-ink-2"
      aria-hidden="true"
    >
      <Icon className="size-5" />
    </span>
  );
}

/**
 * Carte de mission : visuel, titre, description courte, catégorie et durée,
 * puis la récompense en ambre — c'est ce qu'on cherche d'abord dans une
 * grille. La carte entière mène à la fiche, où la mission se lance.
 */
export function OfferCard({
  offer,
  className,
}: {
  offer: OfferItem;
  className?: string;
}) {
  const t = useTranslations("member.missions");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const category = offer.category as Parameters<typeof tCategory>[0];
  return (
    <Card interactive className={cn("group flex h-full flex-col", className)}>
      <NextLink
        href={`/${locale}/app/missions/${offer.id}`}
        className="flex h-full flex-col rounded-lg"
      >
        <div className="flex items-start gap-3 px-4 pt-4">
          <OfferVisual offer={offer} />
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">
              {offer.title}
            </p>
            <p className="mt-0.5 truncate text-[13px] text-muted">
              {offer.partner.internal
                ? t("internal")
                : t("by", { partner: offer.partner.name })}
            </p>
          </div>
          {offer.featured ? (
            <Star
              className="mt-0.5 size-4 shrink-0 fill-current text-highlight"
              aria-label={t("featured")}
            />
          ) : null}
        </div>
        {offer.description ? (
          <p className="mt-3 line-clamp-2 px-4 text-[13px] leading-relaxed text-ink-2">
            {offer.description}
          </p>
        ) : null}
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 px-4 text-xs text-muted">
          <span className="rounded-sm border border-line px-1.5 leading-5">
            {tCategory.has(category) ? tCategory(category) : offer.category}
          </span>
          {offer.estimatedMinutes ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden="true" />
              {t("minutes", { count: offer.estimatedMinutes })}
            </span>
          ) : null}
        </p>
        {/* L'espaceur pousse le pied en bas : les cartes d'une rangée alignent leur récompense. */}
        <div className="min-h-4 flex-1" />
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
          <div className="min-w-0">
            <p className="tabular text-lg font-bold leading-none text-highlight">
              {usd(offer.rewardMicros, locale)}
            </p>
            {offer.variableReward ? (
              <p className="mt-1 truncate text-[11px] text-muted">
                {t("variable")}
              </p>
            ) : null}
          </div>
          <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-accent-solid px-3 text-[13px] font-semibold text-accent-ink transition-colors group-hover:bg-accent-solid-hover">
            {t("start")}
            <ArrowRight
              className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </span>
        </div>
      </NextLink>
    </Card>
  );
}

/** Grille de missions : une colonne sur téléphone, jusqu'à trois sur grand écran. */
export function OfferGrid({
  offers,
  className,
}: {
  offers: OfferItem[];
  className?: string;
}) {
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", className)}>
      {offers.map((offer, index) => (
        <li key={offer.id} className={cn("animate-rise", stagger(index))}>
          <OfferCard offer={offer} />
        </li>
      ))}
    </ul>
  );
}

/** Squelette de la grille : mêmes proportions que les cartes, la page ne saute pas. */
export function OfferGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          <Card className="flex h-[212px] flex-col gap-3 p-4">
            <div className="flex gap-3">
              <Skeleton className="size-12 rounded-md" />
              <div className="flex flex-1 flex-col gap-2 pt-1">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            </div>
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
            <div className="mt-auto flex items-center justify-between border-t border-line pt-3">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-8 w-28 rounded-md" />
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

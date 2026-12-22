"use client";

import { Card, Skeleton, cn, stagger } from "@taskora/ui";
import { ArrowRight, Clock } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import type { OfferList } from "@/lib/api-types";
import { usd } from "@/lib/format";

export type OfferItem = OfferList["items"][number];

/**
 * Carte de mission : catégorie et durée en tête, titre, description courte,
 * puis la récompense en ambre — c'est ce qu'on cherche d'abord dans une
 * grille. Le visuel n'apparaît que si le partenaire en fournit un : un
 * pictogramme générique répété sur chaque carte n'apprend rien. La carte
 * entière mène à la fiche, où la mission se lance ; un seul bouton plein par
 * carte ferait une rangée de boutons identiques.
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
  const Icon = CATEGORY_ICONS[offer.category] ?? CATEGORY_ICONS.MICROTASK;
  const src = offer.imageUrl ?? offer.partner.logoUrl;
  return (
    <Card interactive className={cn("group flex h-full flex-col", className)}>
      <NextLink
        href={`/${locale}/app/missions/${offer.id}`}
        className="flex h-full flex-col rounded-lg p-5"
      >
        <p className="flex items-center gap-x-3 text-xs text-muted">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {tCategory.has(category) ? tCategory(category) : offer.category}
            </span>
          </span>
          {offer.estimatedMinutes ? (
            <span className="inline-flex shrink-0 items-center gap-1">
              <Clock className="size-3.5" aria-hidden="true" />
              {t("minutes", { count: offer.estimatedMinutes })}
            </span>
          ) : null}
        </p>
        <div className="mt-3 flex items-start gap-3">
          {src ? (
            // Les visuels viennent des partenaires, sur des domaines variés : pas d'optimisation d'image Next.
            <img
              src={src}
              alt=""
              width={40}
              height={40}
              loading="lazy"
              className="size-10 shrink-0 rounded-md border border-line object-cover"
            />
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">
              {offer.title}
            </p>
            {offer.partner.internal ? null : (
              <p className="mt-0.5 truncate text-[13px] text-muted">
                {t("by", { partner: offer.partner.name })}
              </p>
            )}
          </div>
        </div>
        {offer.description ? (
          <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-muted">
            {offer.description}
          </p>
        ) : null}
        {/* L'espaceur pousse le pied en bas : les cartes d'une rangée alignent leur récompense. */}
        <div className="min-h-5 flex-1" />
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="tabular font-display text-xl font-bold leading-none tracking-tight text-highlight">
              {usd(offer.rewardMicros, locale)}
            </p>
            {offer.variableReward ? (
              <p className="mt-1 truncate text-[11px] text-muted">
                {t("variable")}
              </p>
            ) : null}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-accent">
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
          <Card className="flex h-[188px] flex-col gap-3 p-5">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="mt-1 h-4 w-4/5" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-3/4" />
            <div className="mt-auto flex items-end justify-between">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-4 w-20" />
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

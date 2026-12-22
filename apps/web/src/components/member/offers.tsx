"use client";

import { Card, Skeleton, cn, stagger } from "@taskora/ui";
import { useLocale, useTranslations } from "next-intl";
import { MissionCard } from "@/components/mission-card";
import type { OfferList } from "@/lib/api-types";
import { usd } from "@/lib/format";

export type OfferItem = OfferList["items"][number];

/**
 * Carte de mission du catalogue : la carte commune (visuel du partenaire ou
 * illustration de la catégorie, récompense en grand) avec les textes du
 * membre. La condition affichée est la première exigence du partenaire, à
 * défaut sa description.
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
    <MissionCard
      href={`/${locale}/app/missions/${offer.id}`}
      code={offer.category}
      category={tCategory.has(category) ? tCategory(category) : offer.category}
      title={offer.title}
      reward={usd(offer.rewardMicros, locale)}
      action={t("start")}
      minutes={offer.estimatedMinutes ? t("minutes", { count: offer.estimatedMinutes }) : null}
      condition={offer.requirements || offer.description}
      partner={offer.partner.internal ? null : t("by", { partner: offer.partner.name })}
      variable={offer.variableReward ? t("variable") : null}
      imageUrl={offer.imageUrl}
      className={className}
    />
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
          <Card className="flex h-[268px] flex-col overflow-hidden">
            <Skeleton className="h-28 rounded-none" />
            <div className="flex flex-1 flex-col gap-2.5 p-4">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-2/3" />
              <div className="mt-auto flex items-end justify-between">
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-7 w-24" />
              </div>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

"use client";

import { Button } from "@taskora/ui";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { OfferCard } from "@/components/member/offers";
import type { OfferList } from "@/lib/api-types";
import { useApi } from "@/lib/hooks";

/**
 * Rangées thématiques au-dessus du catalogue. Une grille triée répond à
 * « qu'y a-t-il ? » ; on arrive pourtant le plus souvent avec une intention
 * — « j'ai cinq minutes », « je veux ce qui rapporte le plus » — et ces
 * rangées y répondent sans toucher aux filtres. Elles lisent le même
 * catalogue que la grille, avec ses propres tris : aucune mise en avant
 * achetée ni montant inventé.
 */
const RAILS = [
  { key: "quick", query: "maxMinutes=10&sort=duration", apply: { maxMinutes: "10", sort: "duration" } },
  { key: "best", query: "sort=reward", apply: { sort: "reward" } },
] as const;

/** En dessous de trois cartes, une rangée ne se lit pas comme une sélection. */
const MIN_ITEMS = 3;

export function OfferRails({ onApply }: { onApply: (changes: Record<string, string>) => void }) {
  return (
    <div className="mb-10 flex flex-col gap-10">
      {RAILS.map((rail) => (
        <Rail key={rail.key} name={rail.key} path={`/offers?${rail.query}&perPage=10`} onAll={() => onApply(rail.apply)} />
      ))}
    </div>
  );
}

function Rail({ name, path, onAll }: { name: "quick" | "best"; path: string; onAll: () => void }) {
  const t = useTranslations("member.missions.rails");
  const offers = useApi<OfferList>(path);
  const list = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  // Les flèches reflètent la position réelle : défilement au doigt, à la
  // molette ou au clavier les met à jour de la même façon.
  const measure = useCallback(() => {
    const node = list.current;
    if (!node) return;
    setEdges({ start: node.scrollLeft <= 4, end: node.scrollLeft + node.clientWidth >= node.scrollWidth - 4 });
  }, []);

  const items = offers.data?.items ?? [];
  useEffect(() => {
    const node = list.current;
    if (!node) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure, items.length]);

  if (items.length < MIN_ITEMS) return null;
  const titleId = `rail-${name}`;

  const scroll = (direction: 1 | -1) => {
    const node = list.current;
    if (!node) return;
    // Presque une largeur : la dernière carte visible reste en vue comme repère.
    node.scrollBy({ left: direction * node.clientWidth * 0.85, behavior: "smooth" });
  };

  return (
    <section aria-labelledby={titleId} className="animate-rise min-w-0">
      <div className="mb-3 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-ink">
            {t(`${name}.title`)}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">{t(`${name}.hint`)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onAll}>
            {t("all")}
            <ArrowRight />
          </Button>
          <div className="hidden items-center gap-1 sm:flex">
            <Button variant="secondary" size="icon" className="size-8" aria-label={t("previous")} disabled={edges.start} onClick={() => scroll(-1)}>
              <ChevronLeft />
            </Button>
            <Button variant="secondary" size="icon" className="size-8" aria-label={t("next")} disabled={edges.end} onClick={() => scroll(1)}>
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>
      <ul
        ref={list}
        onScroll={measure}
        className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:scroll-px-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {items.map((offer) => (
          <li key={offer.id} className="w-[min(78vw,300px)] shrink-0 snap-start">
            <OfferCard offer={offer} />
          </li>
        ))}
      </ul>
    </section>
  );
}

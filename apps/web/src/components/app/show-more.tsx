"use client";

import { cn } from "@taskora/ui";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

/**
 * Replie une longue liste à ses premiers éléments. Une vingtaine de lignes
 * identiques (appareils, sessions, journal) noient l'information utile : on
 * montre les plus parlantes et le reste se déplie à la demande.
 */
export function ShowMoreButton({ hidden, expanded, onToggle }: { hidden: number; expanded: boolean; onToggle: () => void }) {
  const t = useTranslations("common");
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="mt-3 flex items-center gap-1 text-sm font-medium text-accent hover:underline"
    >
      <ChevronDown className={cn("size-4 transition-transform duration-200", expanded && "rotate-180")} aria-hidden="true" />
      {expanded ? t("showLess") : t("showMore", { count: hidden })}
    </button>
  );
}

/** Variante avec son propre état, pour un composant qui reçoit déjà la liste complète. */
export function useShowMore<T>(items: readonly T[], visible = 5): { shown: readonly T[]; toggle: ReactNode } {
  const [expanded, setExpanded] = useState(false);
  return {
    shown: expanded ? items : items.slice(0, visible),
    toggle: <ShowMoreButton hidden={items.length - visible} expanded={expanded} onToggle={() => setExpanded((value) => !value)} />,
  };
}

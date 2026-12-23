import { cn } from "@taskora/ui";
import { ArrowRight, Clock } from "lucide-react";
import NextLink from "next/link";
import { CATEGORY_TONE, CategoryArt } from "@/components/art";

/**
 * Carte de mission commune au catalogue des membres et à la vitrine de
 * l'accueil (sans état ni traduction : chaque appelant fournit ses textes).
 * En tête, le visuel du partenaire s'il en fournit un, sinon l'illustration
 * de la catégorie ; puis le titre, la condition principale, et la récompense
 * en grand, qui est ce qu'on cherche d'abord. Toute la carte est cliquable.
 */
export interface MissionCardProps {
  href: string;
  code: string;
  category: string;
  title: string;
  reward: string;
  action: string;
  minutes?: string | null;
  rate?: string | null;
  condition?: string | null;
  partner?: string | null;
  variable?: string | null;
  imageUrl?: string | null;
  className?: string;
}

const CHIP: Record<string, string> = {
  accent: "bg-accent-soft text-accent",
  highlight: "bg-highlight-soft text-highlight",
  violet: "bg-violet/12 text-violet",
  gain: "bg-gain-soft text-gain",
};

export function MissionCard({ href, code, category, title, reward, action, minutes, rate, condition, partner, variable, imageUrl, className }: MissionCardProps) {
  const tone = CATEGORY_TONE[code] ?? "accent";
  return (
    <NextLink
      href={href}
      className={cn(
        "group flex h-full select-none flex-col overflow-hidden rounded-lg border border-line bg-card shadow-card transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card-hover focus-visible:border-accent",
        className,
      )}
    >
      <div className="relative h-28 shrink-0 overflow-hidden">
        {imageUrl ? (
          // Visuels hébergés chez les partenaires, sur des domaines variés : pas d'optimisation d'image Next.
          <img src={imageUrl} alt="" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        ) : (
          <CategoryArt code={code} className="size-full transition-transform duration-300 group-hover:scale-[1.03]" />
        )}
        <span className={cn("absolute left-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-semibold", CHIP[tone])}>{category}</span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{title}</p>
        {partner ? <p className="mt-0.5 truncate text-[13px] text-muted">{partner}</p> : null}
        {condition ? <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-muted">{condition}</p> : null}
        <div className="min-h-4 flex-1" />
        <div className="flex items-end justify-between gap-3 border-t border-line pt-3">
          <div className="min-w-0">
            <p className="tabular font-display text-2xl font-bold leading-none tracking-tight text-highlight">{reward}</p>
            <p className="mt-1.5 flex items-center gap-2 text-xs text-muted">
              {minutes ? (
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {minutes}
                </span>
              ) : null}
              {rate ? <span className="truncate whitespace-nowrap">{rate}</span> : null}
              {variable ? <span className="truncate">{variable}</span> : null}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-solid px-3 py-1.5 text-[13px] font-semibold text-accent-ink transition-colors group-hover:bg-accent-solid-hover">
            {action}
            <ArrowRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </NextLink>
  );
}

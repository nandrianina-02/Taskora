import { cn } from "@taskora/ui";
import { ArrowRight, Gamepad2, BadgePercent, ClipboardList, CirclePlay, ListChecks, MousePointerClick, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import type { PublicPath } from "@/i18n/routing";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  SURVEY: ClipboardList,
  APP_GAME: Gamepad2,
  SPONSORED: BadgePercent,
  VISIT: MousePointerClick,
  VIDEO: CirclePlay,
  MICROTASK: ListChecks,
};

/** En-tête d'une page intérieure : titre franc, chapeau, aligné à gauche. */
export function PageIntro({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    // Le bandeau reprend la nuit de l'accueil : chaque page publique s'ouvre sur la même signature.
    // La classe « dark » bascule les jetons à l'intérieur : boutons et messages s'y adaptent seuls.
    <div className="dark bg-night text-ink">
      <div className="site-container pb-14 pt-14 lg:pb-16 lg:pt-20">
        <h1 className="animate-rise max-w-3xl text-[2.25rem] font-bold leading-[1.1] text-ink sm:text-5xl">{title}</h1>
        {lead ? <p className="animate-rise stagger-1 mt-5 max-w-2xl text-[17px] leading-relaxed text-ink-2">{lead}</p> : null}
        {children ? <div className="animate-rise stagger-2 mt-8">{children}</div> : null}
      </div>
    </div>
  );
}

/**
 * Section éditoriale : titre dans une colonne étroite à gauche, contenu à droite.
 * Elle entre au défilement par défaut ; `reveal={false}` pour une section
 * toujours visible au chargement.
 */
export function Section({ title, lead, children, className, id, reveal = true }: { title: string; lead?: ReactNode; children: ReactNode; className?: string; id?: string; reveal?: boolean }) {
  return (
    <section id={id} data-reveal={reveal ? "" : undefined} suppressHydrationWarning className={cn("border-b border-line", className)}>
      <div className="grid site-container gap-8 py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:gap-16 lg:py-20">
        <div className="animate-rise">
          <h2 className="text-[1.75rem] font-bold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[2.25rem]">{title}</h2>
          {lead ? <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">{lead}</p> : null}
        </div>
        <div className="animate-rise stagger-1 min-w-0">{children}</div>
      </div>
    </section>
  );
}

export function MoreLink({ href, children }: { href: PublicPath; children: ReactNode }) {
  return (
    <Link href={href} className="group mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
      {children}
      <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

/** Texte en prose simple, pour les pages d'information. */
export function Prose({ children }: { children: ReactNode }) {
  return <div className="max-w-[68ch] text-[15.5px] leading-[1.75] text-ink-2 [&_p+p]:mt-4">{children}</div>;
}

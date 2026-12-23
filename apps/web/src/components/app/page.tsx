"use client";

import { Card, cn } from "@taskora/ui";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import type { ReactNode } from "react";

/** En-tête d'écran : titre, phrase d'explication, actions à droite. */
export function PageHeader({
  title,
  description,
  actions,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="animate-rise mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back ? <div className="mb-3">{back}</div> : null}
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink sm:text-[1.75rem]">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

/** Bloc titré à l'intérieur d'un écran. */
export function Block({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("animate-rise stagger-1", className)}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title ? (
              <h2 className="font-sans text-[17px] font-semibold tracking-normal text-ink">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="mt-1 text-sm text-muted">{description}</p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Liste de propriétés : libellé à gauche, valeur à droite, séparées par des filets. */
export function Details({
  rows,
  className,
  compact,
}: {
  rows: { label: ReactNode; value: ReactNode; hidden?: boolean }[];
  className?: string;
  /** Panneau étroit : libellé à gauche, valeur alignée à droite, sans colonne fixe de 200 px. */
  compact?: boolean;
}) {
  return (
    <dl className={cn("border-t border-line", className)}>
      {rows
        .filter((row) => !row.hidden)
        .map((row, index) => (
          <div
            key={index}
            className={cn(
              "border-b border-line py-3",
              compact
                ? "flex items-baseline justify-between gap-4"
                : "grid gap-1 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)] sm:gap-4",
            )}
          >
            <dt className="text-sm text-muted">{row.label}</dt>
            <dd className={cn("min-w-0 break-words text-sm text-ink", compact && "text-right")}>
              {row.value}
            </dd>
          </div>
        ))}
    </dl>
  );
}

type ValueTone = "gain" | "highlight" | "danger" | "default";
const VALUE_TONES: Record<ValueTone, string> = {
  gain: "text-gain",
  highlight: "text-highlight",
  danger: "text-danger",
  default: "text-ink",
};

/**
 * Chiffre clé dans une bande de chiffres : libellé, valeur, précision. Pas
 * d'icône : le libellé suffit, et une icône par chiffre n'ajoute que du bruit.
 * `href` fait de toute la case un lien vers le détail ; `large` réserve une
 * taille plus forte au chiffre principal de la bande.
 */
export function Metric({
  label,
  value,
  hint,
  tone,
  large,
  href,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: ValueTone;
  large?: boolean;
  href?: string;
  className?: string;
}) {
  const locale = useLocale();
  return (
    <div
      className={cn(
        "relative min-w-0 bg-card px-5 py-4",
        href && "transition-colors hover:bg-surface",
        className,
      )}
    >
      {href ? (
        <NextLink
          href={`/${locale}${href}`}
          aria-label={typeof label === "string" ? label : undefined}
          className="absolute inset-0 focus-visible:outline-offset-[-2px]"
        />
      ) : null}
      <dt className="truncate text-[13px] text-muted">{label}</dt>
      <dd
        className={cn(
          "tabular mt-2 truncate font-display font-bold leading-none tracking-tight",
          large ? "text-[2rem]" : "text-[1.375rem]",
          VALUE_TONES[tone ?? "default"],
        )}
      >
        {value}
      </dd>
      {hint ? (
        <dd className="mt-2 line-clamp-2 text-xs leading-snug text-muted">
          {hint}
        </dd>
      ) : null}
    </div>
  );
}

/**
 * Bande de chiffres : une seule carte découpée par des filets d'un pixel
 * (l'espacement laisse voir la couleur de bordure du fond). Cinq chiffres
 * restent ainsi un ensemble, au lieu de cinq cartes qui se disputent l'œil.
 */
export function Metrics({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "animate-rise grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line shadow-card sm:grid-cols-3 lg:grid-cols-5",
        className,
      )}
    >
      {children}
    </dl>
  );
}

/**
 * Carte statistique autonome, pour une grille de chiffres indépendants
 * (vue d'ensemble de l'administration). `href` rend la carte entière
 * cliquable.
 */
export function StatCard({
  label,
  value,
  hint,
  tone,
  href,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: ValueTone;
  href?: string;
  className?: string;
}) {
  const locale = useLocale();
  const body = (
    <>
      <p className="line-clamp-2 text-[13px] leading-snug text-muted">
        {label}
      </p>
      <p
        className={cn(
          "tabular mt-3 truncate font-display text-[1.625rem] font-bold leading-none tracking-tight",
          VALUE_TONES[tone ?? "default"],
        )}
      >
        {value}
      </p>
      {hint ? (
        <p className="mt-2 line-clamp-2 text-xs leading-snug text-muted">
          {hint}
        </p>
      ) : null}
    </>
  );
  if (!href) return <Card className={cn("p-5", className)}>{body}</Card>;
  return (
    <Card interactive className={cn("relative p-5", className)}>
      <NextLink
        href={`/${locale}${href}`}
        className="absolute inset-0 rounded-lg"
        aria-label={typeof label === "string" ? label : undefined}
      />
      {body}
    </Card>
  );
}

/**
 * Onglets reliés à des adresses : l'onglet ouvert se partage et survit au
 * rechargement. `active` décide de l'onglet ouvert quand l'adresse seule ne
 * suffit pas (paramètre de requête).
 */
export function TabNav({
  label,
  tabs,
  className,
}: {
  label: string;
  tabs: {
    href: string;
    label: ReactNode;
    active?: boolean;
    count?: number;
  }[];
  className?: string;
}) {
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <nav
      aria-label={label}
      className={cn(
        "animate-rise -mx-4 mb-8 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0",
        className,
      )}
    >
      <ul className="flex gap-6">
        {tabs.map((tab) => {
          const href = `/${locale}${tab.href}`;
          const active = tab.active ?? pathname === href;
          return (
            <li key={tab.href}>
              <NextLink
                href={href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 pb-3 text-sm transition-colors",
                  active
                    ? "border-accent font-medium text-ink"
                    : "border-transparent text-muted hover:text-ink",
                )}
              >
                {tab.label}
                {tab.count ? (
                  <span className="tabular rounded-sm bg-sunken px-1.5 text-[11px] font-semibold leading-5 text-ink-2">
                    {tab.count}
                  </span>
                ) : null}
              </NextLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

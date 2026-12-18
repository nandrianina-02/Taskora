import type { Metadata } from "next";
import { getPathname } from "@/i18n/navigation";
import { routing, type Locale, type PublicPath } from "@/i18n/routing";

export const SITE_URL = (process.env.WEB_URL ?? process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");

export function urlFor(locale: Locale, href: PublicPath): string {
  return SITE_URL + getPathname({ locale, href });
}

/** Titre, description, adresse canonique et versions linguistiques d'une page publique (CDC 3, SEO). */
export function pageMetadata(locale: Locale, href: PublicPath, title: string, description: string): Metadata {
  const languages = Object.fromEntries(routing.locales.map((code) => [code, urlFor(code, href)]));
  return {
    title,
    description,
    alternates: { canonical: urlFor(locale, href), languages: { ...languages, "x-default": urlFor(routing.defaultLocale, href) } },
    openGraph: { title, description, url: urlFor(locale, href), siteName: "Taskora", locale: locale === "fr" ? "fr_FR" : "en_US", type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** Les pages privées ne doivent jamais être indexées (CDC 3). */
export const PRIVATE: Metadata = { robots: { index: false, follow: false, nocache: true } };

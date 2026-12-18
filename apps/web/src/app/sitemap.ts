import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, routing } from "@/i18n/routing";
import { urlFor } from "@/lib/seo";

/** Plan du site : pages publiques seulement, chacune avec sa version dans l'autre langue (CDC 3). */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.flatMap((href) =>
    routing.locales.map((locale) => ({
      url: urlFor(locale, href),
      changeFrequency: href === "/" || href === "/status" ? ("daily" as const) : ("weekly" as const),
      priority: href === "/" ? 1 : 0.6,
      alternates: { languages: Object.fromEntries(routing.locales.map((code) => [code, urlFor(code, href)])) },
    })),
  );
}

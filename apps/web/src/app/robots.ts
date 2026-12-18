import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/** Espace membre, administration, API et liens à usage unique sont exclus de l'indexation (CDC 3). */
export default function robots(): MetadataRoute.Robots {
  const production = (process.env.APP_ENV ?? process.env.NODE_ENV) === "production";
  return {
    rules: production
      ? [{ userAgent: "*", allow: "/", disallow: ["/api/", "/fr/app", "/en/app", "/fr/admin", "/en/admin", "/fr/verify-email", "/en/verify-email", "/fr/reset-password", "/en/reset-password", "/fr/confirm-email", "/en/confirm-email", "/fr/auth/", "/en/auth/"] }]
      : // Préproduction et développement ne doivent jamais apparaître dans les moteurs.
        [{ userAgent: "*", disallow: "/" }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}

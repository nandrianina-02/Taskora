import { defineRouting } from "next-intl/routing";

/**
 * Seules les pages publiques ont une adresse traduite (CDC 3, référencement).
 * L'espace membre, l'administration et les écrans de connexion gardent la
 * même adresse dans les deux langues : les liens écrits par le serveur dans
 * les e-mails (« /app/withdrawals/… ») n'ont alors qu'une forme.
 */
export const routing = defineRouting({
  locales: ["fr", "en"],
  defaultLocale: "fr",
  localePrefix: "always",
  localeCookie: { name: "NEXT_LOCALE", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" },
  pathnames: {
    "/": "/",
    "/about": { fr: "/a-propos", en: "/about" },
    "/how-it-works": { fr: "/comment-ca-marche", en: "/how-it-works" },
    "/missions": "/missions",
    "/payouts": { fr: "/moyens-de-paiement", en: "/payout-methods" },
    "/faq": "/faq",
    "/contact": "/contact",
    "/help": { fr: "/aide", en: "/help" },
    "/referral": { fr: "/parrainage", en: "/referral" },
    "/status": { fr: "/statut", en: "/status" },
    "/terms": { fr: "/cgu", en: "/terms" },
    "/privacy": { fr: "/confidentialite", en: "/privacy" },
    "/cookies": "/cookies",
    "/rewards-policy": { fr: "/politique-de-recompenses", en: "/rewards-policy" },
    "/withdrawal-policy": { fr: "/politique-de-retrait", en: "/withdrawal-policy" },
    "/antifraud": { fr: "/regles-antifraude", en: "/anti-fraud-rules" },
    "/login": "/login",
    "/signup": "/signup",
    "/forgot-password": "/forgot-password",
    "/reset-password": "/reset-password",
    "/verify-email": "/verify-email",
    "/confirm-email": "/confirm-email",
    "/auth/google": "/auth/google",
  },
});

export type Locale = (typeof routing.locales)[number];
export type PublicPath = keyof typeof routing.pathnames;

/** Pages publiques indexables, dans l'ordre du plan du site. */
export const PUBLIC_PAGES = [
  "/",
  "/about",
  "/how-it-works",
  "/missions",
  "/payouts",
  "/faq",
  "/contact",
  "/help",
  "/referral",
  "/status",
  "/terms",
  "/privacy",
  "/cookies",
  "/rewards-policy",
  "/withdrawal-policy",
  "/antifraud",
] as const satisfies readonly PublicPath[];

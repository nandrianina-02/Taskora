import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

// Un fichier par espace : le site public ne charge pas les textes de
// l'administration dans son propre fichier source, et chacun reste lisible.
const FILES = ["common", "site", "auth", "member", "admin"] as const;

export async function loadMessages(locale: string): Promise<Record<string, unknown>> {
  const parts = await Promise.all(FILES.map(async (file) => ((await import(`../../messages/${locale}/${file}.json`)) as { default: Record<string, unknown> }).default));
  return Object.assign({}, ...parts) as Record<string, unknown>;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return {
    locale,
    messages: await loadMessages(locale),
    // Fuseau du marché principal pour le rendu serveur ; l'espace membre
    // affiche ses dates dans le navigateur, donc à l'heure locale du membre.
    timeZone: "Indian/Antananarivo",
  };
});

import type admin from "./messages/fr/admin.json";
import type auth from "./messages/fr/auth.json";
import type common from "./messages/fr/common.json";
import type member from "./messages/fr/member.json";
import type site from "./messages/fr/site.json";
import type { routing } from "./src/i18n/routing";

// Les clés de traduction sont vérifiées à la compilation, sur le modèle du
// français ; scripts/check-i18n.mjs vérifie que l'anglais a les mêmes.
declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof common & typeof site & typeof auth & typeof member & typeof admin;
  }
}

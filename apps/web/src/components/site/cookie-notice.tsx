"use client";

import { Button } from "@taskora/ui";
import { Cookie } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { storeValue, useStoredValue } from "@/lib/client";

/**
 * Information sur les cookies (CDC 3, 21). Taskora n'emploie que des cookies
 * nécessaires, exemptés de consentement : un bandeau d'information suffit, et
 * il ne bloque rien.
 */
export function CookieNotice() {
  const t = useTranslations("cookies");
  const seen = useStoredValue("taskora-cookie-notice", "1");
  if (seen) return null;
  return (
    // Sur téléphone, une barre basse d'une ligne : la version longue recouvrait les boutons du bandeau d'accueil.
    <div role="region" aria-label="Cookies" className="animate-rise fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-line bg-canvas px-4 py-2.5 shadow-[0_-8px_24px_-16px_rgb(11_21_51/0.35)] sm:inset-x-3 sm:bottom-3 sm:mx-auto sm:max-w-2xl sm:border sm:p-4 sm:shadow-[0_10px_28px_-14px_rgb(11_21_51/0.35)]">
      <Cookie className="hidden size-5 shrink-0 text-muted sm:block" aria-hidden="true" />
      <p className="flex-1 text-[12px] leading-snug text-ink-2 sm:text-[13px] sm:leading-relaxed">
        <span className="sm:hidden">{t("short")}</span>
        <span className="hidden sm:inline">{t("text")}</span>{" "}
        <Link href="/cookies" className="whitespace-nowrap text-accent underline underline-offset-2">
          {t("more")}
        </Link>
      </p>
      <Button size="sm" variant="secondary" className="shrink-0" onClick={() => storeValue("taskora-cookie-notice", "1")}>
        {t("ok")}
      </Button>
    </div>
  );
}

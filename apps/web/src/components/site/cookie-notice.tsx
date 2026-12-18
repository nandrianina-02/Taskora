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
    <div role="region" aria-label="Cookies" className="animate-rise fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-2xl flex-col gap-3 border border-line bg-canvas p-4 shadow-[0_10px_28px_-14px_rgb(11_21_51/0.35)] sm:flex-row sm:items-center">
      <Cookie className="hidden size-5 shrink-0 text-muted sm:block" aria-hidden="true" />
      <p className="flex-1 text-[13px] leading-relaxed text-ink-2">
        {t("text")}{" "}
        <Link href="/cookies" className="text-accent underline underline-offset-2">
          {t("more")}
        </Link>
      </p>
      <Button size="sm" variant="secondary" onClick={() => storeValue("taskora-cookie-notice", "1")}>
        {t("ok")}
      </Button>
    </div>
  );
}

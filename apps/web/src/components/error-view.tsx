"use client";

import { Button } from "@taskora/ui";
import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Link } from "@/i18n/navigation";

/** Écran d'erreur d'un segment : explique, propose de réessayer, donne la référence à citer au support. */
export function ErrorView({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="animate-rise mx-auto max-w-xl px-5 py-20">
      <h1 className="text-2xl font-bold text-ink">{t("states.errorTitle")}</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{t("states.errorBody")}</p>
      {error.digest ? <p className="mt-3 font-mono text-xs text-muted">{t("states.reference", { id: error.digest })}</p> : null}
      <div className="mt-8 flex flex-wrap gap-3">
        <Button onClick={reset}>
          <RotateCcw />
          {t("common.retry")}
        </Button>
        <Button asChild variant="secondary">
          <Link href="/status">{t("site.footer.status")}</Link>
        </Button>
      </div>
    </div>
  );
}

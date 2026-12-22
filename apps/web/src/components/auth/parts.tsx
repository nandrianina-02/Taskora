"use client";

import { Button, Input, cn } from "@taskora/ui";
import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, type ComponentProps } from "react";

/**
 * Champs des écrans de compte : 44 px partout, cible tactile confortable, et
 * texte à 16 px sur téléphone pour que Safari ne zoome pas à la saisie.
 */
export const AUTH_FIELD = "h-11 sm:h-11";

export function PasswordInput({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  const t = useTranslations("auth");
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input type={visible ? "text" : "password"} className={cn("pr-11", className)} {...props} />
      <button type="button" onClick={() => setVisible((value) => !value)} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-muted transition-colors hover:text-ink" aria-label={visible ? t("hide") : t("show")} aria-pressed={visible}>
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/** La connexion Google passe par l'API (redirection complète), jamais par un script tiers dans la page. */
export function GoogleButton({ locale }: { locale: string }) {
  const t = useTranslations("auth");
  return (
    <>
      <Button asChild variant="secondary" size="lg" className="w-full font-semibold">
        <a href={`/api/v1/auth/google?locale=${locale}`}>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
            <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
            <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
            <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
          </svg>
          {t("googleButton")}
        </a>
      </Button>
      <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-[0.08em] text-muted">
        <span className="h-px flex-1 bg-line" />
        {t("or")}
        <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}

/** Adresse de retour après connexion : uniquement un chemin interne du site. */
export function safeNext(next: string | null | undefined, locale: string): string {
  if (next && /^\/(fr|en)\/[^/\\]/.test(next) && !next.includes("//")) return next;
  return `/${locale}/app`;
}

/** Après connexion, rechargement complet : le cookie neuf est vu par tout le site et les caches repartent de zéro. */
export function goTo(path: string): void {
  window.location.assign(path);
}

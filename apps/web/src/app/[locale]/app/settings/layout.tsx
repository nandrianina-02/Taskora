"use client";

import { cn } from "@taskora/ui";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

const TABS = [
  { key: "profile", href: "/app/settings" },
  { key: "verification", href: "/app/settings/verification" },
  { key: "security", href: "/app/settings/security" },
  { key: "notifications", href: "/app/settings/notifications" },
  { key: "privacy", href: "/app/settings/privacy" },
] as const;

/** Paramètres du compte : un écran par sujet, reliés par des onglets. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("member.settings");
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <>
      <h1 className="animate-rise text-2xl font-bold text-ink sm:text-[1.75rem]">{t("title")}</h1>
      <nav aria-label={t("title")} className="animate-rise -mx-4 mb-10 mt-5 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        <ul className="flex gap-6">
          {TABS.map((tab) => {
            const href = `/${locale}${tab.href}`;
            const active = pathname === href;
            return (
              <li key={tab.key}>
                <NextLink
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn("-mb-px block whitespace-nowrap border-b-2 pb-3 text-sm", active ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink")}
                >
                  {t(`tabs.${tab.key}`)}
                </NextLink>
              </li>
            );
          })}
        </ul>
      </nav>
      {children}
    </>
  );
}

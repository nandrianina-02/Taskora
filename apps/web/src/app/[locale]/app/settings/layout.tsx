"use client";

import { cn } from "@taskora/ui";
import {
  BadgeCheck,
  Bell,
  Lock,
  Palette,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

const TABS = [
  { key: "profile", href: "/app/settings", icon: UserRound },
  { key: "verification", href: "/app/settings/verification", icon: BadgeCheck },
  { key: "security", href: "/app/settings/security", icon: ShieldCheck },
  { key: "notifications", href: "/app/settings/notifications", icon: Bell },
  { key: "appearance", href: "/app/settings/appearance", icon: Palette },
  { key: "privacy", href: "/app/settings/privacy", icon: Lock },
] as const;

/**
 * Paramètres du compte : un écran par sujet. Sur grand écran, les rubriques
 * forment une colonne à gauche avec leur contenu en une ligne ; sur
 * téléphone, des onglets qui défilent.
 */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("member.settings");
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <>
      <h1 className="animate-rise text-2xl font-bold tracking-tight text-ink sm:text-[1.75rem]">
        {t("title")}
      </h1>
      <div className="mt-6 lg:mt-8 lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-10">
        <nav
          aria-label={t("title")}
          className="animate-rise -mx-4 mb-8 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0 lg:sticky lg:top-24 lg:mb-0 lg:self-start lg:overflow-visible lg:border-b-0"
        >
          <ul className="flex gap-6 lg:flex-col lg:gap-1">
            {TABS.map((tab) => {
              const href = `/${locale}${tab.href}`;
              const active = pathname === href;
              return (
                <li key={tab.key}>
                  <NextLink
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 pb-3 text-sm transition-colors lg:mb-0 lg:items-start lg:gap-3 lg:whitespace-normal lg:rounded-md lg:border-b-0 lg:px-3 lg:py-2.5",
                      active
                        ? "border-accent font-medium text-ink lg:bg-accent-soft"
                        : "border-transparent text-muted hover:text-ink lg:hover:bg-sunken",
                    )}
                  >
                    <tab.icon
                      className={cn(
                        "size-4 shrink-0 lg:mt-0.5",
                        active && "lg:text-accent",
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className={cn("block", active && "lg:text-accent")}>
                        {t(`tabs.${tab.key}`)}
                      </span>
                      <span className="hidden text-xs font-normal text-muted lg:block">
                        {t(`tabHints.${tab.key}`)}
                      </span>
                    </span>
                  </NextLink>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </>
  );
}

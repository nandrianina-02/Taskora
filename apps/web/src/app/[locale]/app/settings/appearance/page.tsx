"use client";

import { cn } from "@taskora/ui";
import {
  Languages,
  Monitor,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useCollapsed } from "@/components/app/shell";
import { SettingsSection } from "@/components/member/settings";
import { useTheme, type ThemeChoice } from "@/lib/theme";

/** Choix exclusif présenté en cartes : on voit toutes les options sans ouvrir de liste. */
function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; icon: LucideIcon }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-3 sm:grid-cols-3"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex items-center gap-3 rounded-md border px-4 py-3 text-left text-sm transition-colors duration-150",
              active
                ? "border-accent bg-accent-soft font-medium text-accent"
                : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
            )}
          >
            <option.icon className="size-4 shrink-0" aria-hidden="true" />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export default function AppearancePage() {
  const t = useTranslations("member.settings.appearance");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const [collapsed, toggle] = useCollapsed();

  return (
    <div>
      <p className="animate-rise mb-8 text-sm text-muted">{t("description")}</p>
      <SettingsSection
        title={t("theme")}
        description={t("themeHint")}
        index={0}
      >
        <Choices<ThemeChoice>
          label={t("theme")}
          value={theme}
          onChange={setTheme}
          options={[
            { value: "light", label: tCommon("themes.light"), icon: Sun },
            { value: "dark", label: tCommon("themes.dark"), icon: Moon },
            { value: "system", label: tCommon("themes.system"), icon: Monitor },
          ]}
        />
      </SettingsSection>
      <SettingsSection
        title={t("language")}
        description={t("languageHint")}
        index={1}
      >
        <Choices<"fr" | "en">
          label={t("language")}
          value={locale}
          // Changer de langue, c'est changer d'adresse : la page se recharge dans l'autre langue, au même endroit.
          onChange={(next) => {
            if (next !== locale)
              window.location.assign(
                pathname.replace(/^\/(fr|en)(?=\/|$)/, `/${next}`),
              );
          }}
          options={[
            { value: "fr", label: tCommon("locales.fr"), icon: Languages },
            { value: "en", label: tCommon("locales.en"), icon: Languages },
          ]}
        />
      </SettingsSection>
      <SettingsSection
        title={t("sidebar")}
        description={t("sidebarHint")}
        index={2}
        className="border-b-0"
      >
        <Choices<"full" | "compact">
          label={t("sidebar")}
          value={collapsed ? "compact" : "full"}
          onChange={(next) => {
            if ((next === "compact") !== collapsed) toggle();
          }}
          options={[
            { value: "full", label: t("sidebarFull"), icon: PanelLeft },
            {
              value: "compact",
              label: t("sidebarCompact"),
              icon: PanelLeftClose,
            },
          ]}
        />
      </SettingsSection>
    </div>
  );
}

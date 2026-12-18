"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger, cn } from "@taskora/ui";
import { Check, Languages, Monitor, Moon, Sun } from "lucide-react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { useMounted } from "@/lib/client";
import { useTheme } from "@/lib/theme";

export function ThemeSwitch({ className, tone = "default" }: { className?: string; tone?: "default" | "night" }) {
  const t = useTranslations("common");
  const { theme, setTheme, resolved } = useTheme();
  const mounted = useMounted();
  const Icon = !mounted ? Monitor : resolved === "dark" ? Moon : Sun;
  const options = [
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
    { value: "system", icon: Monitor },
  ] as const;
  return (
    <Menu>
      <MenuTrigger className={cn("inline-flex size-9 items-center justify-center rounded-md", tone === "night" ? "text-night-muted hover:bg-night-2 hover:text-night-ink" : "text-ink-2 hover:bg-surface hover:text-ink", className)} aria-label={t("theme")}>
        <Icon className="size-[18px]" />
      </MenuTrigger>
      <MenuContent className="min-w-40">
        {options.map((option) => (
          <MenuItem key={option.value} onSelect={() => setTheme(option.value)}>
            <option.icon />
            <span className="flex-1">{t(`themes.${option.value}`)}</span>
            {mounted && theme === option.value ? <Check className="!text-accent" /> : null}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function LocaleSwitch({ className, tone = "default" }: { className?: string; tone?: "default" | "night" }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const [, startTransition] = useTransition();

  const change = (next: Locale) => {
    startTransition(() => {
      // Les pages publiques ont une adresse traduite : next-intl la retrouve à
      // partir du chemin interne. Les pages privées gardent la même adresse.
      router.replace({ pathname, params } as unknown as Parameters<typeof router.replace>[0], { locale: next });
    });
  };

  return (
    <Menu>
      <MenuTrigger className={cn("inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium uppercase", tone === "night" ? "text-night-muted hover:bg-night-2 hover:text-night-ink" : "text-ink-2 hover:bg-surface hover:text-ink", className)} aria-label={t("language")}>
        <Languages className="size-4" />
        {locale}
      </MenuTrigger>
      <MenuContent className="min-w-40">
        {routing.locales.map((code) => (
          <MenuItem key={code} onSelect={() => change(code)} lang={code}>
            <span className="flex-1">{t(`locales.${code}`)}</span>
            {code === locale ? <Check className="!text-accent" /> : null}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

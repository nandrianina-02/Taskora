"use client";

import { Dialog, DialogContent, DialogTrigger, Logo, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, cn } from "@taskora/ui";
import { LogOut, Menu as MenuIcon, type LucideIcon } from "lucide-react";
import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { LocaleSwitch, ThemeSwitch } from "../switches";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  exact?: boolean;
  /** Sous-chemins qui ont leur propre entrée et ne doivent pas allumer celle-ci. */
  excludes?: string[];
}
export interface NavGroup {
  label?: string;
  items: NavItem[];
}

function NavLinks({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-6">
      {groups.map((group, index) => (
        <div key={index}>
          {group.label ? <p className="mb-1.5 px-3 text-xs font-medium text-muted">{group.label}</p> : null}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const href = `/${locale}${item.href}`;
              const inside = item.exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
              const active = inside && !item.excludes?.some((path) => pathname.startsWith(`/${locale}${path}`));
              return (
                <li key={item.href}>
                  <NextLink
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn("flex items-center gap-3 rounded-md px-3 py-2 text-[14px] transition-colors", active ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-sunken hover:text-ink")}
                  >
                    <item.icon className="size-[17px] shrink-0" aria-hidden="true" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.badge ? <span className="tabular rounded-sm bg-accent-solid px-1.5 text-[11px] font-semibold leading-5 text-accent-ink">{item.badge > 99 ? "99+" : item.badge}</span> : null}
                  </NextLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Menu du compte : identité, raccourcis et déconnexion. */
export function AccountMenu({ name, email, links }: { name: string; email: string; links: { href: string; label: string; icon: LucideIcon }[] }) {
  const t = useTranslations("common");
  const tApp = useTranslations("member.shell");
  const locale = useLocale();
  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } finally {
      window.location.assign(`/${locale}/login`);
    }
  };
  return (
    <Menu>
      <MenuTrigger className="flex size-9 items-center justify-center rounded-full bg-night text-[13px] font-semibold text-night-ink" aria-label={t("account")}>
        {initials || "?"}
      </MenuTrigger>
      <MenuContent className="min-w-60">
        <MenuLabel>
          <span className="block truncate text-sm font-medium text-ink">{name}</span>
          <span className="block truncate">{email}</span>
        </MenuLabel>
        <MenuSeparator />
        {links.map((link) => (
          <MenuItem key={link.href} asChild>
            <NextLink href={`/${locale}${link.href}`}>
              <link.icon />
              {link.label}
            </NextLink>
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onSelect={() => void logout()}>
          <LogOut />
          {tApp("logout")}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/**
 * Coque de l'espace membre et de l'administration : barre latérale sur grand
 * écran, tiroir sur mobile, barre du haut avec les actions du compte.
 */
export function AppShell({ groups, top, children, home, tag }: { groups: NavGroup[]; top: ReactNode; children: ReactNode; home: string; tag?: string }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="hidden border-r border-line bg-surface lg:flex lg:flex-col">
        <div className="sticky top-0 flex h-screen flex-col">
          <div className="flex h-16 items-center gap-2 px-6">
            <NextLink href={`/${locale}${home}`} className="text-ink" aria-label="Taskora">
              <Logo />
            </NextLink>
            {tag ? <span className="rounded-sm border border-line-strong px-1.5 text-[11px] font-medium leading-5 text-muted">{tag}</span> : null}
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-6 pt-2">
            <NavLinks groups={groups} />
          </div>
          <div className="flex items-center gap-1 border-t border-line px-4 py-3">
            <LocaleSwitch />
            <ThemeSwitch />
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-canvas px-4 sm:px-6 lg:px-10">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger className="inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface lg:hidden" aria-label={t("openMenu")}>
              <MenuIcon className="size-5" />
            </DialogTrigger>
            <DialogContent title={t("menu")} closeLabel={t("close")} className="left-0 top-0 h-full max-h-none w-[86vw] max-w-xs translate-x-0 border-0 border-r">
              <NavLinks groups={groups} onNavigate={() => setOpen(false)} />
              <div className="mt-6 flex items-center gap-1 border-t border-line pt-4">
                <LocaleSwitch />
                <ThemeSwitch />
              </div>
            </DialogContent>
          </Dialog>
          <NextLink href={`/${locale}${home}`} className="text-ink lg:hidden" aria-label="Taskora">
            <Logo />
          </NextLink>
          <div className="ml-auto flex items-center gap-2">{top}</div>
        </header>
        <main id="contenu" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}

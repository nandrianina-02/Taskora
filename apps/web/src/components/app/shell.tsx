"use client";

import {
  CountBadge,
  Dialog,
  DialogContent,
  DialogTrigger,
  Logo,
  LogoMark,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  cn,
} from "@taskora/ui";
import {
  ChevronRight,
  LogOut,
  Menu as MenuIcon,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from "lucide-react";
import NextLink from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  Suspense,
  useCallback,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { api } from "@/lib/api";
import { LocaleSwitch, ThemeSwitch } from "../switches";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
  exact?: boolean;
  /** Paramètres de requête qui distinguent cette entrée d'une autre au même chemin (« Sondages » dans les missions). */
  query?: Record<string, string>;
  /** Sous-chemins qui ont leur propre entrée et ne doivent pas allumer celle-ci. */
  excludes?: string[];
}
export interface NavGroup {
  label?: string;
  items: NavItem[];
}

type Search = { get: (key: string) => string | null } | null;

/**
 * Entrée active : le chemin le plus long qui contient l'adresse, et à chemin
 * égal, celle dont les paramètres correspondent. Sans cette priorité,
 * « Missions » et « Sondages » s'allumeraient ensemble.
 */
function activeItem(
  groups: NavGroup[],
  pathname: string,
  search: Search,
  locale: string,
): { item: NavItem; group: NavGroup } | null {
  let best: { item: NavItem; group: NavGroup; score: number } | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      const href = `/${locale}${item.href}`;
      const inside = item.exact
        ? pathname === href
        : pathname === href || pathname.startsWith(`${href}/`);
      if (
        !inside ||
        item.excludes?.some((path) => pathname.startsWith(`/${locale}${path}`))
      )
        continue;
      const query = Object.entries(item.query ?? {});
      if (query.some(([key, value]) => search?.get(key) !== value)) continue;
      const score = href.length * 10 + query.length;
      if (!best || score > best.score) best = { item, group, score };
    }
  }
  return best;
}

const hrefOf = (item: NavItem, locale: string) =>
  `/${locale}${item.href}${item.query ? `?${new URLSearchParams(item.query).toString()}` : ""}`;

function NavLinks({
  groups,
  collapsed,
  onNavigate,
  search,
}: {
  groups: NavGroup[];
  collapsed?: boolean;
  onNavigate?: () => void;
  search: Search;
}) {
  const locale = useLocale();
  const pathname = usePathname();
  const current = activeItem(groups, pathname, search, locale)?.item;
  return (
    <nav className={cn("flex flex-col", collapsed ? "gap-3" : "gap-6")}>
      {groups.map((group, index) => (
        <div
          key={index}
          className={cn(collapsed && index > 0 && "border-t border-line pt-3")}
        >
          {group.label && !collapsed ? (
            <p className="mb-1.5 px-3 text-xs font-medium text-muted">
              {group.label}
            </p>
          ) : null}
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const active = item === current;
              return (
                <li key={hrefOf(item, locale)}>
                  <NextLink
                    href={hrefOf(item, locale)}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    aria-label={
                      collapsed
                        ? item.badge
                          ? `${item.label} (${item.badge})`
                          : item.label
                        : undefined
                    }
                    className={cn(
                      "relative flex items-center gap-3 rounded-md py-2 text-[14px] transition-colors duration-150",
                      collapsed ? "justify-center px-0" : "px-3",
                      active
                        ? "bg-accent-soft font-medium text-accent"
                        : "text-ink-2 hover:bg-sunken hover:text-ink",
                    )}
                  >
                    <item.icon
                      className="size-[18px] shrink-0"
                      aria-hidden="true"
                    />
                    {collapsed ? null : (
                      <span className="flex-1 truncate">{item.label}</span>
                    )}
                    {/* Le compteur s'efface quand il retombe à zéro et se pose quand il augmente pendant la visite. */}
                    {collapsed ? (
                      <CountBadge
                        dot
                        count={item.badge ?? null}
                        className="absolute right-2 top-1.5 size-2 rounded-full bg-accent-solid"
                      />
                    ) : (
                      <CountBadge
                        count={item.badge ?? null}
                        className="tabular rounded-sm bg-accent-solid px-1.5 text-[11px] font-semibold leading-5 text-accent-ink"
                      />
                    )}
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

/** useSearchParams exige une limite Suspense : sans elle, Next refuse le rendu statique de la coque. */
function SearchAware({
  children,
}: {
  children: (search: Search) => ReactNode;
}) {
  const search = useSearchParams();
  return <>{children(search)}</>;
}
function WithSearch({ children }: { children: (search: Search) => ReactNode }) {
  return (
    <Suspense fallback={children(null)}>
      <SearchAware>{children}</SearchAware>
    </Suspense>
  );
}

/** Menu du compte : identité, raccourcis et déconnexion. */
export function AccountMenu({
  name,
  email,
  links,
}: {
  name: string;
  email: string;
  links: { href: string; label: string; icon: LucideIcon }[];
}) {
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
      <MenuTrigger
        className="flex size-9 items-center justify-center rounded-full border border-line-strong bg-surface text-[13px] font-semibold text-ink transition-colors hover:border-accent"
        aria-label={t("account")}
      >
        {initials || "?"}
      </MenuTrigger>
      <MenuContent className="min-w-60">
        <MenuLabel>
          <span className="block truncate text-sm font-medium text-ink">
            {name}
          </span>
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

/** Fil d'Ariane déduit de la navigation : rubrique, écran, puis « Détail » sur une fiche. */
function Breadcrumb({
  groups,
  search,
}: {
  groups: NavGroup[];
  search: Search;
}) {
  const t = useTranslations("common");
  const locale = useLocale();
  const pathname = usePathname();
  const found = activeItem(groups, pathname, search, locale);
  if (!found) return null;
  const href = `/${locale}${found.item.href}`;
  const deeper = pathname !== href && !found.item.exact;
  return (
    <nav aria-label={t("breadcrumb")} className="hidden min-w-0 lg:block">
      <ol className="flex items-center gap-1.5 text-sm">
        {/* Une rubrique qui porte le même nom que l'écran (« Membres > Membres ») ne s'affiche pas deux fois. */}
        {found.group.label && found.group.label !== found.item.label ? (
          <li className="flex items-center gap-1.5 text-muted">
            {found.group.label}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </li>
        ) : null}
        {/* Sur une sous-page (création d'un retrait, onglet des paramètres), la rubrique
            reste le dernier maillon mais devient un lien : la page elle-même porte son titre,
            un maillon générique « Détail » n'apprendrait rien. */}
        <li className="flex min-w-0 items-center font-medium text-ink">
          {deeper ? (
            <NextLink
              href={hrefOf(found.item, locale)}
              className="truncate hover:text-accent"
            >
              {found.item.label}
            </NextLink>
          ) : (
            <span className="truncate" aria-current="page">
              {found.item.label}
            </span>
          )}
        </li>
      </ol>
    </nav>
  );
}

const COLLAPSE_KEY = "taskora:sidebar";
const subscribeCollapse = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  window.addEventListener("taskora:sidebar", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("taskora:sidebar", onChange);
  };
};

/** Barre latérale réduite aux icônes : choix mémorisé sur l'appareil. */
export function useCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(
    subscribeCollapse,
    () => localStorage.getItem(COLLAPSE_KEY) === "1",
    () => false,
  );
  const toggle = useCallback(() => {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? "0" : "1");
    window.dispatchEvent(new Event("taskora:sidebar"));
  }, [collapsed]);
  return [collapsed, toggle];
}

export interface QuickLink {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
}

/**
 * Barre d'accès rapide sur téléphone : les écrans qu'on ouvre le plus
 * (missions, portefeuille) à portée de pouce, le reste dans le menu.
 */
function QuickBar({
  links,
  onMenu,
}: {
  links: QuickLink[];
  onMenu: () => void;
}) {
  const t = useTranslations("common");
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("quickNav")}
      className="fixed inset-x-0 bottom-0 z-30 select-none border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul
        className="mx-auto grid max-w-md"
        style={{
          gridTemplateColumns: `repeat(${links.length + 1}, minmax(0, 1fr))`,
        }}
      >
        {links.map((link) => {
          const href = `/${locale}${link.href}`;
          const active = link.exact
            ? pathname === href
            : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={link.href}>
              <NextLink
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[11px] transition-colors",
                  active
                    ? "font-medium text-accent"
                    : "text-muted hover:text-ink",
                )}
              >
                <link.icon className="size-5" aria-hidden="true" />
                <span className="max-w-full truncate px-1">{link.label}</span>
              </NextLink>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={onMenu}
            className="flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] text-muted hover:text-ink"
          >
            <MenuIcon className="size-5" aria-hidden="true" />
            {t("menu")}
          </button>
        </li>
      </ul>
    </nav>
  );
}

/**
 * Coque de l'espace membre et de l'administration : barre latérale
 * rétractable sur grand écran, tiroir et barre d'accès rapide sur mobile,
 * barre du haut avec fil d'Ariane et actions du compte.
 */
export function AppShell({
  groups,
  top,
  children,
  home,
  tag,
  quick,
}: {
  groups: NavGroup[];
  top: ReactNode;
  children: ReactNode;
  home: string;
  tag?: string;
  quick?: QuickLink[];
}) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [collapsed, toggle] = useCollapsed();
  return (
    <div
      className={cn(
        "min-h-dvh lg:grid lg:transition-[grid-template-columns] lg:duration-200",
        collapsed
          ? "lg:grid-cols-[72px_minmax(0,1fr)]"
          : "lg:grid-cols-[248px_minmax(0,1fr)]",
      )}
    >
      <aside className="hidden select-none border-r border-line bg-surface lg:block">
        <div className="sticky top-0 flex h-dvh flex-col">
          <div
            className={cn(
              "flex h-16 shrink-0 items-center gap-2 border-b border-line",
              collapsed ? "justify-center px-0" : "px-5",
            )}
          >
            <NextLink
              href={`/${locale}${home}`}
              className="rounded-sm text-ink"
              aria-label="Taskora"
            >
              {collapsed ? <LogoMark className="size-7" /> : <Logo />}
            </NextLink>
            {tag && !collapsed ? (
              <span className="rounded-sm border border-line-strong px-1.5 text-[11px] font-medium leading-5 text-muted">
                {tag}
              </span>
            ) : null}
          </div>
          <div
            className={cn(
              "flex-1 overflow-y-auto pb-6 pt-4",
              collapsed ? "px-2" : "px-3",
            )}
          >
            <WithSearch>
              {(search) => (
                <NavLinks
                  groups={groups}
                  collapsed={collapsed}
                  search={search}
                />
              )}
            </WithSearch>
          </div>
          <div
            className={cn(
              "flex border-t border-line py-3",
              collapsed ? "justify-center" : "px-3",
            )}
          >
            <button
              type="button"
              onClick={toggle}
              className={cn(
                "flex h-9 items-center gap-3 rounded-md text-[13px] text-muted transition-colors hover:bg-sunken hover:text-ink",
                collapsed ? "w-9 justify-center" : "w-full px-3",
              )}
              aria-label={collapsed ? t("expand") : t("collapse")}
              title={collapsed ? t("expand") : undefined}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-[18px]" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="size-[18px]" aria-hidden="true" />
              )}
              {collapsed ? null : t("collapse")}
            </button>
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-16 select-none items-center gap-3 border-b border-line bg-canvas px-4 sm:px-6 lg:px-8">
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger
              className="inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface lg:hidden"
              aria-label={t("openMenu")}
            >
              <MenuIcon className="size-5" />
            </DialogTrigger>
            <DialogContent
              title={t("menu")}
              closeLabel={t("close")}
              className="left-0 top-0 h-full max-h-none w-[86vw] max-w-xs translate-x-0 rounded-none border-0 border-r"
            >
              <WithSearch>
                {(search) => (
                  <NavLinks
                    groups={groups}
                    search={search}
                    onNavigate={() => setOpen(false)}
                  />
                )}
              </WithSearch>
              <div className="mt-6 flex items-center gap-1 border-t border-line pt-4">
                <LocaleSwitch />
                <ThemeSwitch />
              </div>
            </DialogContent>
          </Dialog>
          <NextLink
            href={`/${locale}${home}`}
            className="text-ink lg:hidden"
            aria-label="Taskora"
          >
            <Logo />
          </NextLink>
          <WithSearch>
            {(search) => <Breadcrumb groups={groups} search={search} />}
          </WithSearch>
          <div className="ml-auto flex items-center gap-1 min-[400px]:gap-1.5 sm:gap-2">
            {top}
            <div className="hidden items-center gap-1 border-l border-line pl-2 sm:flex">
              <LocaleSwitch />
              <ThemeSwitch />
            </div>
          </div>
        </header>
        <main
          id="contenu"
          className={cn(
            // Même plafond que le site public : les tableaux profitent d'un grand écran, la marge suit la largeur.
            "mx-auto w-full max-w-[120rem] flex-1 px-4 py-8 sm:px-6 lg:px-10 lg:py-10 2xl:px-14",
            quick && "pb-28 lg:pb-10",
          )}
        >
          {children}
        </main>
      </div>
      {quick ? <QuickBar links={quick} onMenu={() => setOpen(true)} /> : null}
    </div>
  );
}

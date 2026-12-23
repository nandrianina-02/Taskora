"use client";

import { Button, CountBadge, Loader, Notice } from "@taskora/ui";
import {
  Banknote,
  Bell,
  ClipboardList,
  Compass,
  Gamepad2,
  History,
  LayoutDashboard,
  LifeBuoy,
  Scale,
  Settings,
  ShieldCheck,
  ShieldHalf,
  UserPlus,
  Wallet,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useEffect, type ReactNode } from "react";
import {
  AppShell,
  AccountMenu,
  type NavGroup,
  type QuickLink,
} from "@/components/app/shell";
import { api } from "@/lib/api";
import type { Account, WalletSummary } from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { SessionProvider, useSession } from "@/lib/session";

/** Compte courant, partagé par la coque et les écrans : une seule lecture de /users/me par page. */
export function useAccount() {
  return useApi<Account>("/users/me");
}

function Banners({
  account,
  wallet,
}: {
  account?: Account;
  wallet?: WalletSummary;
}) {
  const t = useTranslations("member.banners");
  const locale = useLocale();
  const { run, pending } = useAction();
  if (!account) return null;
  const items: ReactNode[] = [];
  const support = (
    <NextLink
      href={`/${locale}/app/disputes`}
      className="font-medium text-ink underline underline-offset-2"
    >
      {t("contact")}
    </NextLink>
  );
  if (!account.emailVerified) {
    items.push(
      <Notice key="email" tone="warning">
        <span>{t("unverified")}</span>{" "}
        <Button
          variant="link"
          size="sm"
          className="h-auto p-0 align-baseline"
          pending={pending}
          onClick={() =>
            void run(
              () =>
                api("/auth/resend-verification", {
                  body: { email: account.email },
                }),
              { success: t("resent") },
            )
          }
        >
          {t("resend")}
        </Button>
      </Notice>,
    );
  }
  if (account.status === "SUSPENDED") {
    items.push(
      <Notice key="suspended" tone="danger">
        {t("suspended", {
          date: date(account.suspendedUntil, locale, "day"),
          reason: account.statusReason ?? "—",
        })}{" "}
        {support}
      </Notice>,
    );
  }
  if (account.status === "LIMITED") {
    items.push(
      <Notice key="limited" tone="warning">
        {t("limited", { reason: account.statusReason ?? "—" })} {support}
      </Notice>,
    );
  }
  if (wallet?.status === "FROZEN") {
    items.push(
      <Notice key="frozen" tone="danger">
        {t("frozen", { reason: wallet.frozenReason ?? "—" })} {support}
      </Notice>,
    );
  }
  if (!items.length) return null;
  return <div className="animate-fade mb-8 flex flex-col gap-3">{items}</div>;
}

function Shell({ children }: { children: ReactNode }) {
  const t = useTranslations("member.shell");
  const locale = useLocale();
  const session = useSession();
  const account = useAccount();
  const wallet = useApi<WalletSummary>("/wallet");
  const unread = useApi<{ unread: number }>("/notifications/unread-count");
  const reloadUnread = unread.reload;

  // Le compteur suit les notifications qui arrivent pendant la visite, sans
  // recharger la page : une lecture par minute suffit à ce rythme.
  useEffect(() => {
    const timer = window.setInterval(reloadUnread, 60_000);
    return () => window.clearInterval(timer);
  }, [reloadUnread]);

  const count = unread.data?.unread ?? 0;
  // Sondages et jeux sont des vues filtrées du catalogue : même écran, même
  // adresse de base, la catégorie dans la requête (CDC 6).
  const groups: NavGroup[] = [
    {
      label: t("nav.groups.earn"),
      items: [
        {
          href: "/app",
          label: t("nav.dashboard"),
          icon: LayoutDashboard,
          exact: true,
        },
        { href: "/app/missions", label: t("nav.missions"), icon: Compass },
        {
          href: "/app/missions",
          label: t("nav.surveys"),
          icon: ClipboardList,
          query: { category: "SURVEY" },
        },
        {
          href: "/app/missions",
          label: t("nav.games"),
          icon: Gamepad2,
          query: { category: "APP_GAME" },
        },
        { href: "/app/history", label: t("nav.history"), icon: History },
      ],
    },
    {
      label: t("nav.groups.money"),
      items: [
        { href: "/app/wallet", label: t("nav.wallet"), icon: Wallet },
        {
          href: "/app/withdrawals",
          label: t("nav.withdrawals"),
          icon: Banknote,
        },
        { href: "/app/referral", label: t("nav.referral"), icon: UserPlus },
      ],
    },
    {
      label: t("nav.groups.help"),
      items: [
        {
          href: "/app/notifications",
          label: t("nav.notifications"),
          icon: Bell,
          // Inconnu tant que la première lecture n'est pas arrivée : le compteur ne s'anime pas au chargement.
          badge: unread.data ? count : undefined,
        },
        { href: "/app/support", label: t("nav.support"), icon: LifeBuoy },
        { href: "/app/disputes", label: t("nav.disputes"), icon: Scale },
      ],
    },
    {
      label: t("nav.groups.account"),
      items: [
        { href: "/app/settings", label: t("nav.settings"), icon: Settings },
      ],
    },
  ];
  const quick: QuickLink[] = [
    { href: "/app", label: t("nav.home"), icon: LayoutDashboard, exact: true },
    { href: "/app/missions", label: t("nav.missions"), icon: Compass },
    { href: "/app/wallet", label: t("nav.wallet"), icon: Wallet },
    { href: "/app/withdrawals", label: t("nav.withdrawals"), icon: Banknote },
  ];

  const name = account.data
    ? `${account.data.firstName} ${account.data.lastName}`.trim()
    : "";
  const top = (
    <>
      {wallet.data ? (
        <NextLink
          href={`/${locale}/app/wallet`}
          className="flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-2 transition-colors hover:border-line-strong sm:px-2.5"
          aria-label={`${t("available")} ${usd(wallet.data.availableMicros, locale)}`}
        >
          <Wallet className="hidden size-4 text-muted min-[400px]:block" aria-hidden="true" />
          <span className="hidden text-[13px] text-muted md:inline">
            {t("available")}
          </span>
          <span className="tabular text-sm font-semibold text-ink">
            {usd(wallet.data.availableMicros, locale)}
          </span>
        </NextLink>
      ) : null}
      {session.staff ? (
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="hidden md:inline-flex"
        >
          <NextLink href={`/${locale}/admin`}>
            <ShieldHalf />
            {t("admin")}
          </NextLink>
        </Button>
      ) : null}
      <NextLink
        href={`/${locale}/app/notifications`}
        className="relative inline-flex size-9 items-center justify-center rounded-md text-ink-2 hover:bg-surface hover:text-ink"
        aria-label={
          count ? `${t("notifications")} (${count})` : t("notifications")
        }
      >
        <Bell className="size-[18px]" aria-hidden="true" />
        <CountBadge
          count={unread.data ? count : null}
          className="tabular absolute right-1 top-1 min-w-4 rounded-sm bg-accent-solid px-1 text-center text-[10px] font-semibold leading-4 text-accent-ink"
        />
      </NextLink>
      <AccountMenu
        name={name || account.data?.email || ""}
        email={account.data?.email ?? ""}
        links={[
          { href: "/app/settings", label: t("nav.settings"), icon: Settings },
          {
            href: "/app/settings/security",
            label: t("nav.security"),
            icon: ShieldCheck,
          },
          ...(session.staff
            ? [{ href: "/admin", label: t("admin"), icon: ShieldHalf }]
            : []),
        ]}
      />
    </>
  );

  return (
    <AppShell groups={groups} top={top} home="/app" quick={quick}>
      <Banners account={account.data} wallet={wallet.data} />
      {children}
    </AppShell>
  );
}

/** Coque de l'espace membre : session vérifiée, navigation, solde et alertes du compte. */
export function MemberShell({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <SessionProvider>
      <Shell>
        {/* Les écrans lisent leurs filtres dans l'adresse : la limite de Suspense est exigée par Next pour useSearchParams. */}
        <Suspense fallback={<Loader label={t("loading")} />}>
          {children}
        </Suspense>
      </Shell>
    </SessionProvider>
  );
}

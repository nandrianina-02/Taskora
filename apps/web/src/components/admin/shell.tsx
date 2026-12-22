"use client";

import { Button, Logo, Notice } from "@taskora/ui";
import {
  Activity,
  ArrowLeftRight,
  BadgeCheck,
  Banknote,
  BarChart3,
  Ban,
  BookText,
  ClipboardCheck,
  ClipboardList,
  Cog,
  FileBarChart,
  Gavel,
  Handshake,
  Inbox,
  LayoutGrid,
  LifeBuoy,
  ListChecks,
  Mail,
  Radio,
  ScanSearch,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AccountMenu, AppShell, type NavGroup, type NavItem } from "@/components/app/shell";
import type { Account } from "@/lib/api-types";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import type { Queues } from "./types";

interface Entry extends NavItem {
  need: string[];
}

/**
 * Coque de l'administration. La navigation ne montre que ce que les
 * permissions du compte ouvrent (CDC 2.5) : un agent du support ne voit pas
 * les finances, et l'API refuserait de toute façon.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations("admin.shell");
  const tMember = useTranslations("member.shell");
  const session = useSession();
  const me = useApi<Account>(session.staff ? "/users/me" : null);
  // Les files d'attente servent aux pastilles de la navigation, et de sonde :
  // l'API y répond MFA_REQUIRED quand la double authentification manque (CDC 4.5).
  const queues = useApi<Queues>(session.staff && session.can("dashboard.read") ? "/admin/queues" : null);

  if (!session.staff) return <Reserved />;

  const q = queues.data;
  const groups: { label: string; items: Entry[] }[] = [
    {
      label: t("groups.steer"),
      items: [
        { href: "/admin", label: t("nav.overview"), icon: BarChart3, exact: true, need: ["dashboard.read"] },
        { href: "/admin/assistant", label: t("nav.assistant"), icon: ScanSearch, need: ["dashboard.read"] },
        { href: "/admin/reports", label: t("nav.reports"), icon: FileBarChart, need: ["reports.read"] },
      ],
    },
    {
      label: t("groups.people"),
      items: [
        { href: "/admin/users", label: t("nav.users"), icon: Users, need: ["users.read"], badge: q?.verifications },
        { href: "/admin/roles", label: t("nav.roles"), icon: BadgeCheck, need: ["users.read"] },
        { href: "/admin/support", label: t("nav.support"), icon: LifeBuoy, need: ["support.read"], badge: q?.tickets },
        { href: "/admin/disputes", label: t("nav.disputes"), icon: Gavel, need: ["disputes.read"], badge: q?.disputes },
        { href: "/admin/contacts", label: t("nav.contacts"), icon: Mail, need: ["support.read"], badge: q?.contact },
      ],
    },
    {
      label: t("groups.catalog"),
      items: [
        { href: "/admin/partners", label: t("nav.partners"), icon: Handshake, need: ["partners.read"], badge: q?.partnersDown },
        { href: "/admin/offers", label: t("nav.offers"), icon: LayoutGrid, need: ["offers.read"] },
        { href: "/admin/tasks", label: t("nav.tasks"), icon: ClipboardList, need: ["offers.read"] },
        { href: "/admin/submissions", label: t("nav.submissions"), icon: ClipboardCheck, need: ["submissions.review"], badge: q?.submissions },
        { href: "/admin/conversions", label: t("nav.conversions"), icon: ArrowLeftRight, need: ["conversions.read"], badge: q?.rewardsInReview },
        { href: "/admin/webhooks", label: t("nav.webhooks"), icon: Radio, need: ["partners.read"], badge: q?.failedWebhooks },
      ],
    },
    {
      label: t("groups.money"),
      items: [
        { href: "/admin/withdrawals", label: t("nav.withdrawals"), icon: Banknote, need: ["withdrawals.read"], badge: q?.withdrawals },
        { href: "/admin/finance", label: t("nav.finance"), icon: Wallet, need: ["finance.read"], badge: q?.adjustments },
      ],
    },
    {
      label: t("groups.risk"),
      items: [
        { href: "/admin/fraud", label: t("nav.fraud"), icon: ShieldAlert, exact: true, need: ["fraud.read"], badge: q?.fraud },
        { href: "/admin/fraud/blocks", label: t("nav.blocks"), icon: Ban, need: ["fraud.read"] },
      ],
    },
    {
      label: t("groups.content"),
      items: [{ href: "/admin/content", label: t("nav.content"), icon: BookText, need: ["content.manage"] }],
    },
    {
      label: t("groups.system"),
      items: [
        { href: "/admin/settings", label: t("nav.settings"), icon: Cog, need: ["settings.read"] },
        { href: "/admin/system", label: t("nav.audit"), icon: ScrollText, exact: true, need: ["audit.read"] },
        { href: "/admin/system/access", label: t("nav.access"), icon: Activity, need: ["audit.read"] },
        { href: "/admin/system/jobs", label: t("nav.jobs"), icon: ListChecks, need: ["system.manage"] },
      ],
    },
  ];
  const nav: NavGroup[] = groups
    .map((group) => ({ label: group.label, items: group.items.filter((item) => session.can(...item.need)).map(({ need: _need, ...item }) => item) }))
    .filter((group) => group.items.length > 0);

  const account = me.data;
  const name = account ? `${account.firstName} ${account.lastName}`.trim() : "";
  const top = (
    <AccountMenu
      name={name || account?.email || t("team")}
      email={account?.email ?? ""}
      links={[
        { href: "/app", label: tMember("space"), icon: LayoutGrid },
        { href: "/app/settings/security", label: t("security"), icon: ShieldCheck },
      ]}
    />
  );

  return (
    <AppShell groups={nav} top={top} home="/admin" tag={t("tag")}>
      {session.mfaRequired || queues.error?.code === "MFA_REQUIRED" ? <MfaRequired /> : children}
    </AppShell>
  );
}

function MfaRequired() {
  const t = useTranslations("admin.shell");
  const locale = useLocale();
  return (
    <div className="animate-rise max-w-2xl">
      <Notice tone="warning" icon={<ShieldCheck />} title={t("mfaTitle")}>
        <p>{t("mfaBody")}</p>
        <Button asChild size="sm" className="mt-3">
          <NextLink href={`/${locale}/app/settings/security`}>{t("mfaAction")}</NextLink>
        </Button>
      </Notice>
    </div>
  );
}

/** Compte membre sans rôle d'équipe : on le dit, sans rien montrer de l'administration. */
function Reserved() {
  const t = useTranslations("admin.shell");
  const tMember = useTranslations("member.shell");
  const locale = useLocale();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center border-b border-line px-6">
        <NextLink href={`/${locale}`} className="text-ink" aria-label="Taskora">
          <Logo />
        </NextLink>
      </header>
      <main id="contenu" className="animate-rise mx-auto w-full max-w-xl px-6 py-20">
        <Inbox className="size-6 text-muted" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold text-ink">{t("reservedTitle")}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-muted">{t("reservedBody")}</p>
        <Button asChild className="mt-8">
          <NextLink href={`/${locale}/app`}>{tMember("space")}</NextLink>
        </Button>
      </main>
    </div>
  );
}

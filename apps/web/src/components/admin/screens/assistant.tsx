"use client";

import {
  Badge,
  Card,
  CardHeader,
  Segmented,
  Tip,
  cn,
  stagger,
} from "@taskora/ui";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Info,
  type LucideIcon,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { ErrorState, RowsSkeleton } from "@/components/app/data";
import { number, percent, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { useAdminHref } from "../kit";
import type { AdminOverview } from "../types";

type Severity = "critical" | "warning" | "info";
type Range = "7d" | "30d";

interface Finding {
  key: string;
  severity: Severity;
  title: string;
  body: string;
  href?: string;
  need?: string;
}

const SEVERITY: Record<
  Severity,
  {
    icon: LucideIcon;
    tone: "danger" | "warning" | "info";
    color: string;
    rank: number;
  }
> = {
  critical: {
    icon: AlertOctagon,
    tone: "danger",
    color: "text-danger",
    rank: 0,
  },
  warning: {
    icon: AlertTriangle,
    tone: "warning",
    color: "text-warn",
    rank: 1,
  },
  info: { icon: Info, tone: "info", color: "text-accent", rank: 2 },
};

/*
 * Seuils des signaux. Ils sont volontairement simples et écrits ici, en clair :
 * un administrateur doit pouvoir comprendre pourquoi un point remonte, et un
 * seuil se discute mieux quand il est lisible que lorsqu'il sort d'un modèle.
 */
const REVERSAL_ALERT = 0.1; // au-delà de 10 % d'annulations, un partenaire ou une fraude est en cause
const MARGIN_DROP = 0.7; // marge tombée sous 70 % de la période précédente
const SIGNUP_SPIKE = 3; // inscriptions triplées : vague de faux comptes possible (CDC 14)
const SIGNUP_SPIKE_MIN = 20; // en dessous, un triplement n'est que du bruit
const REJECTION_ALERT = 0.3; // plus de 30 % de conversions refusées chez un partenaire
const REJECTION_MIN = 10;

const ratio = (
  part: bigint | string | number,
  whole: bigint | string | number,
) => {
  const total = Number(whole);
  return total > 0 ? Number(part) / total : null;
};

/**
 * Assistant de l'administration : il lit les indicateurs que l'API sert déjà et
 * en tire des points d'attention et une synthèse. Il ne déclenche aucune
 * action : modifier un solde ou valider un paiement reste un geste humain,
 * tracé et soumis aux permissions (CDC 2.5, 16).
 */
export function AssistantScreen() {
  const t = useTranslations("admin.assistant");
  const locale = useLocale();
  const session = useSession();
  const to = useAdminHref();
  const [range, setRange] = useState<Range>("7d");
  const { data, error, reload } = useApi<AdminOverview>(
    `/admin/overview?range=${range}`,
    { keep: true },
  );

  const findings = data
    ? analyse(data, t, locale).filter(
        (item) => !item.need || session.can(item.need),
      )
    : [];
  const sorted = [...findings].sort(
    (a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank,
  );

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {t("title")}
            {/* Mention courte ; le détail reste à portée de survol ou de clavier. */}
            <Tip content={t("readOnlyBody")}>
              <button type="button" className="rounded-sm border border-line px-2 py-0.5 font-sans text-xs font-medium tracking-normal text-muted transition-colors hover:text-ink">
                {t("readOnlyTitle")}
              </button>
            </Tip>
          </span>
        }
        description={t("description")}
        actions={
          <Segmented<Range>
            label={t("period")}
            value={range}
            onChange={setRange}
            options={[
              { value: "7d", label: t("ranges.7d") },
              { value: "30d", label: t("ranges.30d") },
            ]}
          />
        }
      />

      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={5} /> : null}
      {data ? (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Card className="animate-rise stagger-1 self-start">
            <CardHeader
              title={t("findings.title")}
              description={t("findings.hint")}
              action={
                sorted.length ? (
                  <Badge
                    tone={
                      sorted.some((item) => item.severity === "critical")
                        ? "danger"
                        : "warning"
                    }
                  >
                    {t("findings.count", { count: sorted.length })}
                  </Badge>
                ) : null
              }
            />
            {sorted.length ? (
              <ul className="divide-y divide-line">
                {sorted.map((item, index) => {
                  const level = SEVERITY[item.severity];
                  return (
                    <li
                      key={item.key}
                      className={cn(
                        "animate-fade flex gap-4 px-5 py-4",
                        stagger(index),
                      )}
                    >
                      <level.icon
                        className={cn("mt-0.5 size-5 shrink-0", level.color)}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-ink">{item.title}</p>
                          <Badge tone={level.tone}>
                            {t(`severity.${item.severity}`)}
                          </Badge>
                        </div>
                        <p className="mt-1 text-sm leading-relaxed text-muted">
                          {item.body}
                        </p>
                        {item.href ? (
                          <NextLink
                            href={to(item.href)}
                            className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
                          >
                            {t("open")}
                            <ArrowRight
                              className="size-3.5"
                              aria-hidden="true"
                            />
                          </NextLink>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex items-start gap-3 px-5 py-6">
                <CheckCircle2
                  className="mt-0.5 size-5 shrink-0 text-gain"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-medium text-ink">{t("findings.none")}</p>
                  <p className="mt-1 text-sm text-muted">
                    {t("findings.noneHint")}
                  </p>
                </div>
              </div>
            )}
          </Card>

          <div className="flex flex-col gap-8">
            <Card className="animate-rise stagger-2">
              <CardHeader
                title={t("summary.title")}
                description={t(`summary.period.${range}`)}
              />
              <div className="flex flex-col gap-3 px-5 py-4 text-sm leading-relaxed text-ink-2">
                {summary(data, t, locale).map((line, index) => (
                  <p key={index}>{line}</p>
                ))}
              </div>
            </Card>
            {session.can("reports.read") ? (
              <Card className="animate-rise stagger-3">
                <CardHeader
                  title={t("reports.title")}
                  description={t("reports.hint")}
                />
                <ul className="divide-y divide-line">
                  {(
                    [
                      ["/reports", "reports.exports"],
                      ["/analytics?kind=partners", "reports.partners"],
                      ["/analytics?kind=users", "reports.users"],
                      ["/analytics?kind=finance", "reports.finance"],
                    ] as const
                  ).map(([href, key]) => (
                    <li key={href}>
                      <NextLink
                        href={to(href)}
                        className="group flex items-center gap-3 px-5 py-3 text-sm text-ink-2 hover:text-ink"
                      >
                        <span className="flex-1">{t(key)}</span>
                        <ArrowRight
                          className="size-4 text-muted transition-transform duration-150 group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </NextLink>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

type T = ReturnType<typeof useTranslations<"admin.assistant">>;

/** Lit la vue d'ensemble et en tire les points à examiner, du plus grave au plus anodin. */
function analyse(data: AdminOverview, t: T, locale: string): Finding[] {
  const out: Finding[] = [];
  const q = data.queues;
  const money = (micros: bigint | string) => usd(micros, locale);

  if (q.unknownPayments > 0) {
    out.push({
      key: "unknown",
      severity: "critical",
      title: t("rules.unknown.title", { count: q.unknownPayments }),
      body: t("rules.unknown.body"),
      href: "/withdrawals?payment=UNKNOWN",
      need: "withdrawals.read",
    });
  }
  if (BigInt(data.treasury.variance) !== 0n) {
    out.push({
      key: "variance",
      severity: "critical",
      title: t("rules.variance.title"),
      body: t("rules.variance.body", { amount: money(data.treasury.variance) }),
      href: "/finance",
      need: "finance.read",
    });
  }
  if (
    data.treasury.coverageBps !== null &&
    data.treasury.coverageBps < 10_000
  ) {
    out.push({
      key: "coverage",
      severity: "critical",
      title: t("rules.coverage.title"),
      body: t("rules.coverage.body", {
        coverage: percent(data.treasury.coverageBps, locale),
      }),
      href: "/finance",
      need: "finance.read",
    });
  }
  for (const partner of data.partners) {
    if (partner.status === "ACTIVE" && partner.connectionStatus === "FAILED") {
      out.push({
        key: `down-${partner.id}`,
        severity: "warning",
        title: t("rules.partnerDown.title", { name: partner.name }),
        body: t("rules.partnerDown.body"),
        href: `/partners/${partner.id}`,
        need: "partners.read",
      });
    } else if (partner.syncErrors > 0) {
      out.push({
        key: `sync-${partner.id}`,
        severity: "warning",
        title: t("rules.sync.title", { name: partner.name }),
        body: t("rules.sync.body", { count: partner.syncErrors }),
        href: `/partners/${partner.id}`,
        need: "partners.read",
      });
    }
    const rejected = ratio(partner.rejected, partner.conversions);
    if (
      partner.conversions >= REJECTION_MIN &&
      rejected !== null &&
      rejected > REJECTION_ALERT
    ) {
      out.push({
        key: `rejected-${partner.id}`,
        severity: "warning",
        title: t("rules.rejected.title", { name: partner.name }),
        body: t("rules.rejected.body", {
          rate: percent(Math.round(rejected * 10_000), locale),
          count: partner.conversions,
        }),
        href: `/conversions?partnerId=${partner.id}&status=REJECTED`,
        need: "conversions.read",
      });
    }
  }
  if (q.failedWebhooks > 0) {
    out.push({
      key: "webhooks",
      severity: "warning",
      title: t("rules.webhooks.title", { count: q.failedWebhooks }),
      body: t("rules.webhooks.body"),
      href: "/webhooks?status=FAILED",
      need: "partners.read",
    });
  }
  const reversed = ratio(data.money.reversedMicros, data.money.confirmedMicros);
  if (reversed !== null && reversed > REVERSAL_ALERT) {
    out.push({
      key: "reversed",
      severity: "warning",
      title: t("rules.reversed.title"),
      body: t("rules.reversed.body", {
        rate: percent(Math.round(reversed * 10_000), locale),
        amount: money(data.money.reversedMicros),
      }),
      href: "/conversions",
      need: "conversions.read",
    });
  }
  const previousMargin = Number(data.previousMoney.commissionMicros);
  if (
    previousMargin > 0 &&
    Number(data.money.commissionMicros) < previousMargin * MARGIN_DROP
  ) {
    out.push({
      key: "margin",
      severity: "warning",
      title: t("rules.margin.title"),
      body: t("rules.margin.body", {
        current: money(data.money.commissionMicros),
        previous: money(data.previousMoney.commissionMicros),
      }),
      href: "/analytics?kind=finance",
      need: "reports.read",
    });
  }
  if (
    data.users.new >= SIGNUP_SPIKE_MIN &&
    data.users.new > data.users.previousNew * SIGNUP_SPIKE
  ) {
    out.push({
      key: "signups",
      severity: "warning",
      title: t("rules.signups.title"),
      body: t("rules.signups.body", {
        current: number(data.users.new, locale),
        previous: number(data.users.previousNew, locale),
      }),
      href: "/fraud",
      need: "fraud.read",
    });
  }
  if (q.fraud > 0) {
    out.push({
      key: "fraud",
      severity: "warning",
      title: t("rules.fraud.title", { count: q.fraud }),
      body: t("rules.fraud.body"),
      href: "/fraud?status=OPEN",
      need: "fraud.read",
    });
  }
  if (q.withdrawals > 0) {
    out.push({
      key: "withdrawals",
      severity: "info",
      title: t("rules.withdrawals.title", { count: q.withdrawals }),
      body: t("rules.withdrawals.body", { amount: money(q.withdrawalsMicros) }),
      href: "/withdrawals?status=IN_REVIEW",
      need: "withdrawals.read",
    });
  }
  if (q.toPay > 0) {
    out.push({
      key: "toPay",
      severity: "info",
      title: t("rules.toPay.title", { count: q.toPay }),
      body: t("rules.toPay.body"),
      href: "/withdrawals?status=APPROVED",
      need: "withdrawals.read",
    });
  }
  if (q.disputes + q.tickets > 0) {
    out.push({
      key: "support",
      severity: "info",
      title: t("rules.support.title", { count: q.disputes + q.tickets }),
      body: t("rules.support.body", {
        disputes: q.disputes,
        tickets: q.tickets,
      }),
      href: "/support",
      need: "support.read",
    });
  }
  return out;
}

/** Synthèse rédigée à partir des chiffres : rien n'est estimé, chaque nombre vient de l'API. */
function summary(data: AdminOverview, t: T, locale: string): string[] {
  const change = (current: number, previous: number) =>
    previous > 0
      ? percent(Math.round(((current - previous) / previous) * 10_000), locale)
      : null;
  const signups = change(data.users.new, data.users.previousNew);
  const margin = change(
    Number(data.money.commissionMicros),
    Number(data.previousMoney.commissionMicros),
  );
  return [
    signups === null
      ? t("summary.members", {
          count: number(data.users.new, locale),
          active: number(data.users.active, locale),
        })
      : t("summary.membersChange", {
          count: number(data.users.new, locale),
          active: number(data.users.active, locale),
          change: signups,
        }),
    t("summary.conversions", {
      approved: number(data.conversions.approved, locale),
      pending: number(data.conversions.pending, locale),
      rejected: number(data.conversions.rejected, locale),
    }),
    margin === null
      ? t("summary.money", {
          revenue: usd(data.money.confirmedMicros, locale),
          rewards: usd(data.money.userMicros, locale),
          margin: usd(data.money.commissionMicros, locale),
        })
      : t("summary.moneyChange", {
          revenue: usd(data.money.confirmedMicros, locale),
          rewards: usd(data.money.userMicros, locale),
          margin: usd(data.money.commissionMicros, locale),
          change: margin,
        }),
    t("summary.withdrawals", {
      count: data.money.withdrawals,
      amount: usd(data.money.withdrawnMicros, locale),
    }),
  ];
}

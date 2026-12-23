"use client";

import { Card, CardHeader, Input, Select, cn, stagger } from "@taskora/ui";
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCheck,
  ChevronRight,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  Block,
  Details,
  Metric,
  Metrics,
  PageHeader,
} from "@/components/app/page";
import {
  DataTable,
  ErrorState,
  Money,
  RowsSkeleton,
  Status,
} from "@/components/app/data";
import { countryLabel, number, percent, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";
import { useSession } from "@/lib/session";
import { BarList, TrendChart } from "../charts";
import { AdminLink, Filters, SubNav, useAdminHref } from "../kit";
import type {
  AdminOverview,
  FinanceReport,
  MissionReport,
  PartnerReport,
  Queues,
  UserReport,
} from "../types";
import NextLink from "next/link";

const RANGES = ["today", "7d", "30d", "90d", "365d", "custom"] as const;

/** Période commune à tout l'écran : tous les chiffres portent sur la même tranche (CDC 24). */
function PeriodFilter() {
  const t = useTranslations("admin.overview");
  const { get, set } = useSearch();
  const range = get("range", "30d");
  return (
    <Filters>
      <label className="block w-full sm:w-56">
        <span className="sr-only">{t("period")}</span>
        <Select
          value={range}
          onChange={(event) =>
            set({
              range: event.target.value === "30d" ? null : event.target.value,
            })
          }
          aria-label={t("period")}
        >
          {RANGES.map((value) => (
            <option key={value} value={value}>
              {t(`ranges.${value}`)}
            </option>
          ))}
        </Select>
      </label>
      {range === "custom" ? (
        <>
          <label className="flex items-center gap-2 text-sm text-muted">
            {t("from")}
            <Input
              type="date"
              value={get("from")}
              onChange={(event) => set({ from: event.target.value })}
              className="w-40"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-muted">
            {t("to")}
            <Input
              type="date"
              value={get("to")}
              onChange={(event) => set({ to: event.target.value })}
              className="w-40"
            />
          </label>
        </>
      ) : null}
    </Filters>
  );
}

function usePeriodQuery() {
  const { params } = useSearch();
  const range = params.get("range") ?? "30d";
  // Une période personnalisée incomplète n'est pas envoyée : l'API la refuserait.
  if (range === "custom" && !(params.get("from") && params.get("to")))
    return null;
  return apiQuery(params, ["range", "from", "to"]);
}

/** Variation par rapport à la période précédente, en texte et en flèche : jamais la couleur seule. */
function Delta({ current, previous }: { current: number; previous: number }) {
  const t = useTranslations("admin.overview");
  const locale = useLocale();
  if (!previous) return <>{t("noPrevious")}</>;
  const change = ((current - previous) / previous) * 10_000;
  const Icon = change >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5">
      <Icon className="size-3.5" aria-hidden="true" />
      {t("vsPrevious", { change: percent(Math.round(change), locale) })}
    </span>
  );
}

const dollars = (micros: string | number) => Number(micros) / 1_000_000;

export function OverviewScreen() {
  const t = useTranslations("admin.overview");
  const locale = useLocale();
  const session = useSession();
  const query = usePeriodQuery();
  const { data, error, reload } = useApi<AdminOverview>(
    query === null ? null : `/admin/overview${query}`,
    { keep: true },
  );
  const money = (value: number) => usd(Math.round(value * 1_000_000), locale);
  const compact = (value: number) =>
    new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  const count = (value: number) => number(value, locale);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <SubNav
        items={[
          { href: "", label: t("tabs.overview"), exact: true },
          {
            href: "/analytics",
            label: t("tabs.analytics"),
            hidden: !session.can("reports.read"),
          },
        ]}
      />
      <PeriodFilter />
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={6} /> : null}
      {data ? (
        <div className="flex flex-col gap-8">
          {/* Huit chiffres en une bande découpée par des filets, plutôt que huit cartes identiques. */}
          <Metrics className="sm:grid-cols-2 lg:grid-cols-4">
            {[
              <Metric
                key="members"
                label={t("kpi.members")}
                value={count(data.users.total)}
                hint={
                  <>
                    {t("kpi.newCount", { count: count(data.users.new) })} ·{" "}
                    <Delta
                      current={data.users.new}
                      previous={data.users.previousNew}
                    />
                  </>
                }
                href={session.can("users.read") ? "/admin/users" : undefined}
              />,
              <Metric
                key="active"
                label={t("kpi.activeUsers")}
                value={count(data.users.active)}
                hint={t("kpi.activeHint")}
              />,
              <Metric
                key="revenue"
                label={t("kpi.revenue")}
                value={usd(data.money.confirmedMicros, locale)}
                hint={t("kpi.revenueHint", {
                  received: usd(data.money.receivedMicros, locale),
                })}
              />,
              <Metric
                key="rewards"
                label={t("kpi.rewards")}
                value={usd(data.money.userMicros, locale)}
                hint={t("kpi.conversionsHint", {
                  pending: data.conversions.pending,
                  total: data.conversions.total,
                })}
              />,
              <Metric
                key="withdrawals"
                label={t("kpi.pendingWithdrawals")}
                value={count(data.queues.withdrawals)}
                tone={data.queues.withdrawals > 0 ? "highlight" : undefined}
                hint={
                  data.queues.withdrawals > 0
                    ? usd(data.queues.withdrawalsMicros, locale)
                    : t("kpi.nothingPending")
                }
                href={
                  session.can("withdrawals.read")
                    ? "/admin/withdrawals?status=IN_REVIEW"
                    : undefined
                }
              />,
              <Metric
                key="margin"
                label={t("kpi.margin")}
                value={usd(data.money.commissionMicros, locale)}
                tone="gain"
                hint={
                  <Delta
                    current={dollars(data.money.commissionMicros)}
                    previous={dollars(data.previousMoney.commissionMicros)}
                  />
                }
              />,
              <Metric
                key="missions"
                label={t("kpi.missions")}
                value={count(data.catalog.available)}
                hint={t("kpi.missionsHint")}
                href={session.can("offers.read") ? "/admin/offers" : undefined}
              />,
              <Metric
                key="partners"
                label={t("kpi.integrations")}
                value={t("kpi.integrationsValue", {
                  ok: healthy(data.partners),
                  total: data.partners.length,
                })}
                tone={data.queues.partnersDown > 0 ? "danger" : undefined}
                hint={
                  data.queues.partnersDown > 0
                    ? t("kpi.integrationsDown", {
                        count: data.queues.partnersDown,
                      })
                    : t("kpi.integrationsOk")
                }
                href={
                  session.can("partners.read") ? "/admin/partners" : undefined
                }
              />,
            ]}
          </Metrics>

          <QueuesBlock queues={data.queues} />

          <Card className="animate-rise stagger-2">
            <CardHeader title={t("trends")} />
            <div
              className={cn(
                "grid gap-10 p-5 lg:grid-cols-2",
                query === null && "opacity-60",
              )}
            >
              <TrendChart
                title={t("series.gross")}
                points={data.series.map((row) => ({
                  day: row.day,
                  value: dollars(row.grossMicros),
                }))}
                format={money}
                axis={compact}
              />
              <TrendChart
                title={t("series.commission")}
                points={data.series.map((row) => ({
                  day: row.day,
                  value: dollars(row.commissionMicros),
                }))}
                format={money}
                axis={compact}
              />
              <TrendChart
                title={t("series.signups")}
                points={data.series.map((row) => ({
                  day: row.day,
                  value: row.signups,
                }))}
                format={count}
              />
              <TrendChart
                title={t("series.conversions")}
                points={data.series.map((row) => ({
                  day: row.day,
                  value: row.conversions,
                }))}
                format={count}
              />
            </div>
          </Card>

          <div className="grid gap-8 lg:grid-cols-2">
            <Card className="animate-rise stagger-3">
              <CardHeader
                title={t("money.title")}
                description={t("money.hint")}
              />
              <div className="px-5 pb-2">
                <Details
                  rows={[
                    {
                      label: t("money.announced"),
                      value: <Money micros={data.money.announcedMicros} />,
                    },
                    {
                      label: t("money.confirmed"),
                      value: <Money micros={data.money.confirmedMicros} />,
                    },
                    {
                      label: t("money.received"),
                      value: <Money micros={data.money.receivedMicros} />,
                    },
                    {
                      label: t("money.user"),
                      value: <Money micros={data.money.userMicros} />,
                    },
                    {
                      label: t("money.commission"),
                      value: (
                        <Money micros={data.money.commissionMicros} gain />
                      ),
                    },
                    {
                      label: t("money.reversed"),
                      value: <Money micros={data.money.reversedMicros} />,
                    },
                    {
                      label: t("money.fees"),
                      value: <Money micros={data.money.feesMicros} />,
                    },
                  ]}
                />
              </div>
            </Card>
            <Card className="animate-rise stagger-3">
              <CardHeader
                title={t("treasury.title")}
                description={t("treasury.hint")}
                action={
                  session.can("finance.read") ? (
                    <AdminLink href="/finance" className="text-sm">
                      {t("treasury.open")}
                    </AdminLink>
                  ) : null
                }
              />
              <div className="px-5 pb-2">
                <Details
                  rows={[
                    {
                      label: t("treasury.cash"),
                      value: <Money micros={data.treasury.cash} />,
                    },
                    {
                      label: t("treasury.owed"),
                      value: (
                        <Money
                          micros={
                            BigInt(data.treasury.owedAvailable) +
                            BigInt(data.treasury.owedLocked)
                          }
                        />
                      ),
                    },
                    {
                      label: t("treasury.receivable"),
                      value: <Money micros={data.treasury.receivable} />,
                    },
                    {
                      label: t("treasury.reserve"),
                      value: <Money micros={data.treasury.reserve} />,
                    },
                    {
                      label: t("treasury.coverage"),
                      value:
                        data.treasury.coverageBps === null ? (
                          "—"
                        ) : (
                          <span className="tabular">
                            {percent(data.treasury.coverageBps, locale)}
                          </span>
                        ),
                    },
                    {
                      label: t("treasury.variance"),
                      value: (
                        <Money
                          micros={data.treasury.variance}
                          className={
                            BigInt(data.treasury.variance) !== 0n
                              ? "text-danger"
                              : undefined
                          }
                        />
                      ),
                    },
                  ]}
                />
              </div>
            </Card>
          </div>

          <Card className="animate-rise stagger-4">
            <CardHeader title={t("partners")} />
            <div className="p-5">
              <PartnerTable rows={data.partners} />
            </div>
          </Card>

          <Card className="animate-rise stagger-4">
            <CardHeader
              title={t("countries")}
              description={t("countriesHint")}
            />
            <div className="p-5">
              {data.countries.length ? (
                <BarList
                  rows={data.countries.slice(0, 8).map((row) => ({
                    key: row.country,
                    label: countryLabel(row.country, locale),
                    value: Number(row.earned),
                    display: usd(row.earned, locale),
                    detail: t("countryUsers", { count: row.users }),
                  }))}
                />
              ) : (
                <p className="text-sm text-muted">{t("noData")}</p>
              )}
            </div>
          </Card>
        </div>
      ) : null}
    </>
  );
}

/** Une intégration compte comme opérationnelle si le partenaire est actif et que sa dernière connexion n'a pas échoué. */
function healthy(partners: PartnerReport) {
  return partners.filter(
    (partner) =>
      partner.status === "ACTIVE" && partner.connectionStatus !== "FAILED",
  ).length;
}

function QueuesBlock({ queues }: { queues: Queues }) {
  const t = useTranslations("admin.overview.queues");
  const tTitle = useTranslations("admin.overview");
  const to = useAdminHref();
  const session = useSession();
  const items: {
    key: string;
    count: number;
    href: string;
    need: string;
    amount?: string;
    urgent?: boolean;
  }[] = [
    {
      key: "withdrawals",
      count: queues.withdrawals,
      href: "/withdrawals?status=IN_REVIEW",
      need: "withdrawals.read",
      amount: queues.withdrawalsMicros,
    },
    {
      key: "toPay",
      count: queues.toPay,
      href: "/withdrawals?status=APPROVED",
      need: "withdrawals.read",
    },
    {
      key: "unknownPayments",
      count: queues.unknownPayments,
      href: "/withdrawals?payment=UNKNOWN",
      need: "withdrawals.read",
      urgent: true,
    },
    {
      key: "processing",
      count: queues.processing,
      href: "/withdrawals?status=PROCESSING",
      need: "withdrawals.read",
    },
    {
      key: "submissions",
      count: queues.submissions,
      href: "/submissions?status=SUBMITTED",
      need: "submissions.review",
    },
    {
      key: "rewardsInReview",
      count: queues.rewardsInReview,
      href: "/conversions?review=true",
      need: "conversions.read",
    },
    {
      key: "disputes",
      count: queues.disputes,
      href: "/disputes?status=OPEN",
      need: "disputes.read",
    },
    {
      key: "tickets",
      count: queues.tickets,
      href: "/support",
      need: "support.read",
    },
    {
      key: "contact",
      count: queues.contact,
      href: "/contacts?handled=false",
      need: "support.read",
    },
    {
      key: "fraud",
      count: queues.fraud,
      href: "/fraud?status=OPEN",
      need: "fraud.read",
    },
    {
      key: "verifications",
      count: queues.verifications,
      href: "/users",
      need: "users.read",
    },
    {
      key: "adjustments",
      count: queues.adjustments,
      href: "/finance/adjustments?status=PENDING_APPROVAL",
      need: "wallets.read",
    },
    {
      key: "failedWebhooks",
      count: queues.failedWebhooks,
      href: "/webhooks?status=FAILED",
      need: "partners.read",
      urgent: true,
    },
    {
      key: "partnersDown",
      count: queues.partnersDown,
      href: "/partners",
      need: "partners.read",
      urgent: true,
    },
  ];
  // Seules les files qui attendent une action s'affichent ; les files vides restent à un clic, repliées.
  const allowed = items.filter((item) => session.can(item.need));
  const visible = allowed.filter((item) => item.count > 0);
  const idle = allowed.filter((item) => item.count === 0);
  return (
    <Card className="animate-rise stagger-1">
      <CardHeader title={tTitle("queuesTitle")} />
      {visible.length === 0 ? (
        <p className="flex items-center gap-2 px-5 pt-4 text-sm text-ink-2">
          <CheckCheck className="size-4 text-gain" aria-hidden="true" />
          {t("allClear")}
        </p>
      ) : null}
      <ul className="grid px-5 pb-1 sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
        {visible.map((item, index) => (
          <li
            key={item.key}
            className={cn("animate-fade border-b border-line", stagger(index))}
          >
            <NextLink
              href={to(item.href)}
              className="group flex items-center gap-3 py-3"
            >
              <span
                className={cn(
                  "tabular w-10 font-display text-lg font-bold",
                  item.count === 0
                    ? "text-muted"
                    : item.urgent
                      ? "text-danger"
                      : "text-ink",
                )}
              >
                {item.count}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block truncate text-sm group-hover:text-ink",
                    item.count === 0 ? "text-muted" : "font-medium text-ink",
                  )}
                >
                  {t(item.key as Parameters<typeof t>[0])}
                </span>
                {item.amount && item.count ? (
                  <span className="block text-xs text-muted">
                    <Money micros={item.amount} />
                  </span>
                ) : null}
              </span>
              <ChevronRight
                className="size-4 text-muted group-hover:text-ink"
                aria-hidden="true"
              />
            </NextLink>
          </li>
        ))}
      </ul>
      {idle.length ? (
        <details className="group px-5 pb-4 pt-2">
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-[13px] text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform duration-(--motion-disclosure) ease-(--ease-out-soft) group-open:rotate-90" aria-hidden="true" />
            {t("idle", { count: idle.length })}
          </summary>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
            {idle.map((item) => (
              <li key={item.key}>
                <NextLink href={to(item.href)} className="text-[13px] text-muted hover:text-ink hover:underline">
                  {t(item.key as Parameters<typeof t>[0])}
                </NextLink>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

function PartnerTable({ rows }: { rows: PartnerReport }) {
  const t = useTranslations("admin.analytics.partners");
  const locale = useLocale();
  const to = useAdminHref();
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      empty={
        <p className="border-y border-line py-6 text-sm text-muted">
          {t("empty")}
        </p>
      }
      columns={[
        {
          key: "name",
          header: t("name"),
          cell: (row) => (
            <NextLink
              href={to(`/partners/${row.id}`)}
              className="font-medium text-ink hover:text-accent"
            >
              {row.name}
            </NextLink>
          ),
        },
        {
          key: "status",
          header: t("status"),
          cell: (row) => <Status kind="partner" value={row.status} />,
        },
        {
          key: "conversions",
          header: t("conversions"),
          align: "right",
          cell: (row) => (
            <span className="tabular">{number(row.conversions, locale)}</span>
          ),
        },
        {
          key: "rate",
          header: t("rate"),
          align: "right",
          cell: (row) => (
            <span className="tabular">
              {row.conversionRate === null
                ? "—"
                : percent(Math.round(row.conversionRate * 10_000), locale)}
            </span>
          ),
        },
        {
          key: "revenue",
          header: t("revenue"),
          align: "right",
          cell: (row) => <Money micros={row.revenueMicros} />,
        },
        {
          key: "commission",
          header: t("commission"),
          align: "right",
          cell: (row) => <Money micros={row.commissionMicros} gain />,
        },
        {
          key: "hours",
          header: t("hours"),
          align: "right",
          cell: (row) => (
            <span className="tabular">
              {row.validationHours === null
                ? "—"
                : number(row.validationHours, locale, 1)}
            </span>
          ),
        },
        {
          key: "errors",
          header: t("errors"),
          align: "right",
          cell: (row) => (
            <span
              className={cn("tabular", row.syncErrors > 0 && "text-danger")}
            >
              {row.syncErrors}
            </span>
          ),
        },
      ]}
    />
  );
}

/* --- Analyses (CDC 24) ---------------------------------------------------- */

const KINDS = ["partners", "users", "missions", "finance"] as const;

export function AnalyticsScreen() {
  const t = useTranslations("admin.analytics");
  const tOverview = useTranslations("admin.overview");
  const { get, set } = useSearch();
  const kind = (KINDS as readonly string[]).includes(get("kind"))
    ? (get("kind") as (typeof KINDS)[number])
    : "partners";
  const query = usePeriodQuery();
  const { data, error, reload } = useApi<
    PartnerReport | UserReport | MissionReport | FinanceReport
  >(query === null ? null : `/admin/analytics/${kind}${query}`, {
    keep: false,
  });
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <SubNav
        items={[
          { href: "", label: tOverview("tabs.overview"), exact: true },
          { href: "/analytics", label: tOverview("tabs.analytics") },
        ]}
      />
      <Filters>
        <div
          className="flex max-w-full gap-1 overflow-x-auto rounded-md border border-line p-0.5"
          role="group"
          aria-label={t("kind")}
        >
          {KINDS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={kind === value}
              onClick={() => set({ kind: value === "partners" ? null : value })}
              className={cn(
                "shrink-0 whitespace-nowrap rounded-[5px] px-3 py-1.5 text-sm transition-colors",
                kind === value
                  ? "bg-sunken font-medium text-ink"
                  : "text-muted hover:text-ink",
              )}
            >
              {t(`kinds.${value}`)}
            </button>
          ))}
        </div>
      </Filters>
      <PeriodFilter />
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={6} /> : null}
      {data && kind === "partners" ? (
        <PartnerTable rows={data as PartnerReport} />
      ) : null}
      {data && kind === "users" ? (
        <UsersReport report={data as UserReport} />
      ) : null}
      {data && kind === "missions" ? (
        <MissionsReport rows={data as MissionReport} />
      ) : null}
      {data && kind === "finance" ? (
        <FinanceAnalytics report={data as FinanceReport} />
      ) : null}
    </>
  );
}

function UsersReport({ report }: { report: UserReport }) {
  const t = useTranslations("admin.analytics.users");
  const locale = useLocale();
  const steps = [
    "signups",
    "verified",
    "started",
    "converted",
    "withdrew",
  ] as const;
  const base = report.funnel.signups || 0;
  return (
    <div className="flex flex-col gap-12">
      <Block
        title={t("funnel")}
        description={
          report.funnel.firstHours === null
            ? undefined
            : t("firstHours", {
                hours: number(report.funnel.firstHours, locale, 1),
              })
        }
      >
        <BarList
          rows={steps.map((step) => ({
            key: step,
            label: t(`steps.${step}`),
            value: report.funnel[step],
            display: (
              <>
                {number(report.funnel[step], locale)}
                <span className="ml-2 text-muted">
                  {base
                    ? percent(
                        Math.round((report.funnel[step] / base) * 10_000),
                        locale,
                      )
                    : "—"}
                </span>
              </>
            ),
          }))}
        />
      </Block>
      <Block title={t("cohorts")} description={t("cohortsHint")}>
        <DataTable
          rows={report.cohorts}
          rowKey={(row) => row.week}
          empty={
            <p className="border-y border-line py-6 text-sm text-muted">
              {t("empty")}
            </p>
          }
          columns={[
            { key: "week", header: t("week"), cell: (row) => row.week },
            {
              key: "size",
              header: t("size"),
              align: "right",
              cell: (row) => <span className="tabular">{row.size}</span>,
            },
            ...(["w1", "w2", "w4", "w8"] as const).map((week) => ({
              key: week,
              header: t(week),
              align: "right" as const,
              cell: (row: UserReport["cohorts"][number]) => (
                <span className="tabular">
                  {row.size
                    ? percent(
                        Math.round((row[week] / row.size) * 10_000),
                        locale,
                      )
                    : "—"}
                </span>
              ),
            })),
          ]}
        />
      </Block>
      <Block title={t("countries")}>
        <BarList
          rows={report.countries
            .slice(0, 10)
            .map((row) => ({
              key: row.country,
              label: countryLabel(row.country, locale),
              value: row.signups,
              display: number(row.signups, locale),
            }))}
        />
      </Block>
    </div>
  );
}

function MissionsReport({ rows }: { rows: MissionReport }) {
  const t = useTranslations("admin.analytics.missions");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.id}
      empty={
        <p className="border-y border-line py-6 text-sm text-muted">
          {t("empty")}
        </p>
      }
      columns={[
        {
          key: "title",
          header: t("mission"),
          cell: (row) => (
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-ink">{row.title}</span>
              <span className="text-xs text-muted">
                {row.partner} ·{" "}
                {tCategory.has(row.category as Parameters<typeof tCategory>[0])
                  ? tCategory(row.category as Parameters<typeof tCategory>[0])
                  : row.category}
              </span>
            </span>
          ),
        },
        {
          key: "impressions",
          header: t("impressions"),
          align: "right",
          cell: (row) => (
            <span className="tabular">{number(row.impressions, locale)}</span>
          ),
        },
        {
          key: "starts",
          header: t("starts"),
          align: "right",
          cell: (row) => (
            <span className="tabular">{number(row.starts, locale)}</span>
          ),
        },
        {
          key: "conversions",
          header: t("conversions"),
          align: "right",
          cell: (row) => (
            <span className="tabular">{number(row.conversions, locale)}</span>
          ),
        },
        {
          key: "rejected",
          header: t("rejected"),
          align: "right",
          cell: (row) => (
            <span className="tabular">{number(row.rejected, locale)}</span>
          ),
        },
        {
          key: "success",
          header: t("success"),
          align: "right",
          cell: (row) => (
            <span className="tabular">
              {row.successRate === null
                ? "—"
                : percent(Math.round(row.successRate * 10_000), locale)}
            </span>
          ),
        },
        {
          key: "revenue",
          header: t("revenue"),
          align: "right",
          cell: (row) => <Money micros={row.revenue} />,
        },
      ]}
    />
  );
}

function FinanceAnalytics({ report }: { report: FinanceReport }) {
  const t = useTranslations("admin.analytics.finance");
  const tOverview = useTranslations("admin.overview.money");
  const locale = useLocale();
  return (
    <div className="flex flex-col gap-12">
      <Metrics>
        <Metric
          label={tOverview("confirmed")}
          value={usd(report.money.confirmedMicros, locale)}
        />
        <Metric
          label={tOverview("commission")}
          value={usd(report.money.commissionMicros, locale)}
          tone="gain"
        />
        <Metric
          label={tOverview("reversed")}
          value={usd(report.money.reversedMicros, locale)}
        />
        <Metric
          label={t("referral")}
          value={usd(report.referralMicros, locale)}
        />
        <Metric
          label={t("campaigns")}
          value={usd(report.campaignMicros, locale)}
        />
      </Metrics>
      <Block title={t("methods")}>
        <DataTable
          rows={report.methods}
          rowKey={(row) => row.channel}
          empty={
            <p className="border-y border-line py-6 text-sm text-muted">
              {t("empty")}
            </p>
          }
          columns={[
            {
              key: "channel",
              header: t("channel"),
              cell: (row) => (
                <span className="font-mono text-[13px]">{row.channel}</span>
              ),
            },
            {
              key: "count",
              header: t("count"),
              align: "right",
              cell: (row) => <span className="tabular">{row.count}</span>,
            },
            {
              key: "amount",
              header: t("amount"),
              align: "right",
              cell: (row) => <Money micros={row.amountMicros} />,
            },
            {
              key: "fees",
              header: t("fees"),
              align: "right",
              cell: (row) => <Money micros={row.feeMicros} />,
            },
          ]}
        />
      </Block>
      <Block title={t("countries")}>
        <DataTable
          rows={report.countries}
          rowKey={(row) => row.country}
          empty={
            <p className="border-y border-line py-6 text-sm text-muted">
              {t("empty")}
            </p>
          }
          columns={[
            {
              key: "country",
              header: t("country"),
              cell: (row) => countryLabel(row.country, locale),
            },
            {
              key: "gross",
              header: t("gross"),
              align: "right",
              cell: (row) => <Money micros={row.grossMicros} />,
            },
            {
              key: "user",
              header: t("user"),
              align: "right",
              cell: (row) => <Money micros={row.userMicros} />,
            },
            {
              key: "commission",
              header: t("commission"),
              align: "right",
              cell: (row) => <Money micros={row.commissionMicros} gain />,
            },
            {
              key: "withdrawn",
              header: t("withdrawn"),
              align: "right",
              cell: (row) => <Money micros={row.withdrawnMicros} />,
            },
          ]}
        />
      </Block>
    </div>
  );
}

"use client";

import { Button, Input, cn } from "@taskora/ui";
import { ArrowRight, Compass } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Block, Metric, Metrics, PageHeader } from "@/components/app/page";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { CategoryBars, EarningsChart, EarningsTable } from "@/components/member/chart";
import { OfferRows } from "@/components/member/offers";
import { useAccount } from "@/components/member/shell";
import type { Overview, Series } from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";

const RANGES = ["today", "7d", "30d", "90d", "365d", "custom"] as const;
type Range = (typeof RANGES)[number];

/** Filtre de période : préréglages d'abord, période libre ensuite (CDC 5.2). */
function RangePicker() {
  const t = useTranslations("member.dashboard.chart");
  const { get, set } = useSearch();
  const range = (RANGES as readonly string[]).includes(get("range")) ? (get("range") as Range) : "30d";
  const [from, setFrom] = useState(get("from"));
  const [to, setTo] = useState(get("to"));
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div role="group" aria-label={t("title")} className="flex max-w-full overflow-x-auto border border-line">
        {RANGES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={range === value}
            onClick={() => set(value === "custom" ? { range: value } : { range: value === "30d" ? null : value, from: null, to: null })}
            className={cn("h-9 shrink-0 whitespace-nowrap border-r border-line px-3 text-[13px] last:border-r-0", range === value ? "bg-ink font-medium text-canvas" : "text-ink-2 hover:bg-surface")}
          >
            {t(`ranges.${value}`)}
          </button>
        ))}
      </div>
      {range === "custom" ? (
        <form
          className="animate-fade flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (from && to) set({ range: "custom", from, to });
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("from")}
            <Input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="h-9 w-40 sm:h-9" required />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("to")}
            <Input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className="h-9 w-40 sm:h-9" required />
          </label>
          <Button type="submit" size="sm" variant="secondary" className="h-9">
            {t("apply")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function Earnings() {
  const t = useTranslations("member.dashboard");
  const locale = useLocale();
  const { params } = useSearch();
  const range = params.get("range") ?? "30d";
  // Une période libre incomplète ne part pas à l'API : elle répondrait 422.
  const ready = range !== "custom" || (params.get("from") && params.get("to"));
  const stats = useApi<Series>(ready ? `/users/me/stats${apiQuery(params, ["range", "from", "to"])}` : null, { keep: true });
  const series = stats.data;
  return (
    <Block title={t("chart.title")} description={t("ledger")} actions={null}>
      <div className="mb-5">
        <RangePicker />
      </div>
      {stats.error && !series ? (
        <ErrorState error={stats.error} onRetry={stats.reload} />
      ) : !series ? (
        <RowsSkeleton rows={4} />
      ) : (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <p className="mb-4 text-sm text-ink-2">{t("chart.total", { amount: usd(series.totals.earnedMicros, locale), count: series.totals.missions })}</p>
            {series.totals.earnedMicros === "0" ? (
              <p className="border-y border-line py-10 text-sm text-muted">{t("chart.empty")}</p>
            ) : series.points.length > 1 ? (
              <>
                <EarningsChart series={series} stale={stats.stale} />
                <EarningsTable series={series} />
              </>
            ) : (
              // Une seule journée : une colonne unique ne dit rien de plus que le chiffre.
              <p className={cn("font-display text-5xl font-bold text-ink transition-opacity", stats.stale && "opacity-50")}>{usd(series.totals.earnedMicros, locale)}</p>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t("categories")}</h3>
            {series.categories.length ? <CategoryBars categories={series.categories} /> : <p className="border-y border-line py-6 text-sm text-muted">{t("chart.empty")}</p>}
          </div>
        </div>
      )}
    </Block>
  );
}

export default function DashboardPage() {
  const t = useTranslations("member.dashboard");
  const locale = useLocale();
  const account = useAccount();
  const overview = useApi<Overview>("/users/me/overview");
  const data = overview.data;

  return (
    <>
      <PageHeader
        title={account.data?.firstName ? t("greeting", { name: account.data.firstName }) : t("title")}
        description={t("description")}
        actions={
          <Button asChild>
            <NextLink href={`/${locale}/app/missions`}>
              <Compass />
              {t("start")}
            </NextLink>
          </Button>
        }
      />

      {overview.error && !data ? <ErrorState error={overview.error} onRetry={overview.reload} /> : null}

      {data ? (
        <>
          {/* L'en-tête porte déjà un filet : les chiffres s'appuient dessus au lieu d'en tracer un second. */}
          <Metrics className="border-t-0 pt-0">
            <Metric label={t("available")} value={usd(data.wallet.availableMicros, locale)} tone="gain" />
            <Metric label={t("pending")} value={usd(data.wallet.pendingMicros, locale)} hint={t("pendingHint")} />
            <Metric label={t("locked")} value={usd(data.wallet.lockedMicros, locale)} hint={t("lockedHint")} />
            <Metric label={t("earned")} value={usd(data.wallet.earnedMicros, locale)} />
            <Metric label={t("withdrawn")} value={usd(data.wallet.withdrawnMicros, locale)} />
          </Metrics>
          <dl className="animate-rise stagger-1 mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {(
              [
                ["completed", data.missions.completed],
                ["inProgress", data.missions.inProgress],
                ["rejected", data.missions.rejected],
                ["disputed", data.missions.disputed],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="flex items-baseline gap-2">
                <dt className="text-muted">{t(key)}</dt>
                <dd className="tabular font-semibold text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </>
      ) : !overview.error ? (
        <RowsSkeleton rows={2} />
      ) : null}

      <div className="mt-12 flex flex-col gap-14">
        <Earnings />

        <Block
          title={t("activity.title")}
          actions={
            <NextLink href={`/${locale}/app/history`} className="inline-flex items-center gap-1 text-sm text-accent hover:underline">
              {t("activity.all")}
              <ArrowRight className="size-4" aria-hidden="true" />
            </NextLink>
          }
        >
          <DataTable
            rows={data?.activity}
            loading={overview.loading}
            rowKey={(row) => row.id}
            empty={<Empty icon={<Compass />} title={t("activity.empty")} />}
            columns={[
              { key: "mission", header: t("activity.mission"), cell: (row) => <span className="font-medium text-ink">{row.title}</span> },
              { key: "partner", header: t("activity.partner"), cell: (row) => row.partner, className: "hidden md:table-cell" },
              { key: "date", header: t("activity.date"), cell: (row) => date(row.createdAt, locale), className: "hidden sm:table-cell whitespace-nowrap" },
              { key: "reference", header: t("activity.reference"), cell: (row) => <span className="font-mono text-xs">{row.reference}</span>, className: "hidden lg:table-cell" },
              { key: "status", header: t("activity.status"), cell: (row) => <Status kind="reward" value={row.status} /> },
              { key: "reward", header: t("activity.reward"), align: "right", cell: (row) => <Money micros={row.rewardMicros} gain={row.status === "AVAILABLE"} /> },
            ]}
          />
        </Block>

        <Block
          title={t("recommended.title")}
          actions={
            <NextLink href={`/${locale}/app/missions`} className="inline-flex items-center gap-1 text-sm text-accent hover:underline">
              {t("recommended.all")}
              <ArrowRight className="size-4" aria-hidden="true" />
            </NextLink>
          }
        >
          {data ? data.recommended.length ? <OfferRows offers={data.recommended} /> : <Empty icon={<Compass />} title={t("recommended.empty")} /> : <RowsSkeleton rows={3} />}
        </Block>
      </div>
    </>
  );
}

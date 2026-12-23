"use client";

import {
  Button,
  Card,
  CardHeader,
  Input,
  Segmented,
  cn,
  stagger,
} from "@taskora/ui";
import {
  ArrowRight,
  Banknote,
  Compass,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import {
  Empty,
  ErrorState,
  Money,
  RowsSkeleton,
  Status,
} from "@/components/app/data";
import {
  CategoryBars,
  EarningsChart,
  EarningsTable,
} from "@/components/member/chart";
import { Goals, InProgress, Upcoming, WalletHero } from "@/components/member/dashboard";
import { OfferGrid, OfferGridSkeleton } from "@/components/member/offers";
import { useAccount } from "@/components/member/shell";
import { channelName } from "@/components/member/withdrawals";
import type { Overview, Series, Withdrawals } from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";

/*
 * Périodes proposées : semaine, mois, année, puis période libre (CDC 5.2).
 * L'adresse garde les valeurs historiques de l'API (7d, 30d, 365d) : un
 * lien partagé avant la refonte ouvre toujours la bonne période.
 */
const PERIODS = [
  { value: "7d", key: "week" },
  { value: "30d", key: "month" },
  { value: "365d", key: "year" },
  { value: "custom", key: "custom" },
] as const;
const KNOWN = ["today", "7d", "30d", "90d", "365d", "custom"];

function RangePicker() {
  const t = useTranslations("member.dashboard");
  const { get, set } = useSearch();
  const range = KNOWN.includes(get("range")) ? get("range") : "30d";
  const [from, setFrom] = useState(get("from"));
  const [to, setTo] = useState(get("to"));
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Segmented
        label={t("chart.title")}
        value={range}
        options={PERIODS.map((period) => ({
          value: period.value,
          label: t(`periods.${period.key}`),
        }))}
        onChange={(value) =>
          set(
            value === "custom"
              ? { range: value }
              : { range: value === "30d" ? null : value, from: null, to: null },
          )
        }
      />
      {range === "custom" ? (
        <form
          className="animate-fade flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (from && to) set({ range: "custom", from, to });
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("chart.from")}
            <Input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="h-9 w-40 sm:h-9"
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t("chart.to")}
            <Input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
              className="h-9 w-40 sm:h-9"
              required
            />
          </label>
          <Button type="submit" size="sm" variant="secondary" className="h-9">
            {t("chart.apply")}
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
  const stats = useApi<Series>(
    ready
      ? `/users/me/stats${apiQuery(params, ["range", "from", "to"])}`
      : null,
    { keep: true },
  );
  const series = stats.data;
  return (
    <Card className="animate-rise stagger-2 min-w-0">
      <CardHeader title={t("chart.title")} />
      <div className="p-5">
        <div className="mb-5">
          <RangePicker />
        </div>
        {stats.error && !series ? (
          <ErrorState error={stats.error} onRetry={stats.reload} />
        ) : !series ? (
          <RowsSkeleton rows={4} />
        ) : (
          <div
            className={cn(
              "grid gap-8",
              series.categories.length > 0 &&
                "xl:grid-cols-[minmax(0,1fr)_240px]",
            )}
          >
            <div className="min-w-0">
              {series.totals.earnedMicros === "0" ? (
                <p className="py-6 text-sm text-muted">{t("chart.empty")}</p>
              ) : series.points.length > 1 ? (
                <>
                  <p className="mb-4 text-sm text-ink-2">
                    {t("chart.total", {
                      amount: usd(series.totals.earnedMicros, locale),
                      count: series.totals.missions,
                    })}
                  </p>
                  <EarningsChart series={series} stale={stats.stale} />
                  <EarningsTable series={series} />
                </>
              ) : (
                // Une seule journée : une colonne unique ne dit rien de plus que le chiffre.
                <p
                  className={cn(
                    "font-display text-5xl font-bold text-ink transition-opacity",
                    stats.stale && "opacity-50",
                  )}
                >
                  {usd(series.totals.earnedMicros, locale)}
                </p>
              )}
            </div>
            {/* Sans gain sur la période, une seconde colonne vide répéterait le même message. */}
            {series.categories.length ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-ink">
                  {t("categories")}
                </h3>
                <CategoryBars categories={series.categories} />
              </div>
            ) : null}
          </div>
        )}
      </div>
    </Card>
  );
}

/** Premier jour du mois et jour courant, dans le fuseau du navigateur. */
function monthBounds(): { from: string; to: string } {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return { from: `${today.slice(0, 8)}01`, to: today };
}

type FeedEntry = {
  id: string;
  at: string;
  kind: "reward" | "withdrawal";
  title: string;
  meta: string;
  micros: string;
  status: string;
  href: string;
};

/**
 * Activité récente : missions et récompenses (registre des conversions) et
 * demandes de retrait, fondues dans un seul fil par date.
 */
function Activity({
  overview,
}: {
  overview: ReturnType<typeof useApi<Overview>>;
}) {
  const t = useTranslations("member.dashboard.activity");
  const locale = useLocale();
  const withdrawals = useApi<Withdrawals>("/withdrawals?page=1&perPage=5");
  const entries: FeedEntry[] = [
    ...(overview.data?.activity ?? []).map((row) => ({
      id: `r-${row.id}`,
      at: String(row.createdAt),
      kind: "reward" as const,
      title: row.title,
      meta: row.partner,
      micros: String(row.rewardMicros),
      status: row.status,
      href: "/app/history",
    })),
    ...(withdrawals.data?.items ?? []).map((row) => ({
      id: `w-${row.id}`,
      at: String(row.createdAt),
      kind: "withdrawal" as const,
      title: t("withdrawal"),
      meta: channelName(row.channel, locale),
      micros: String(row.amountMicros),
      status: row.status,
      href: `/app/withdrawals/${row.id}`,
    })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 6);
  const loading = !overview.data && !overview.error;
  return (
    <Card className="animate-rise stagger-3 flex min-w-0 flex-col">
      <CardHeader
        title={t("title")}
        action={
          <NextLink
            href={`/${locale}/app/history`}
            className="inline-flex items-center gap-1 rounded-sm text-[13px] font-medium text-accent hover:underline"
          >
            {t("all")}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </NextLink>
        }
      />
      {loading ? (
        <RowsSkeleton rows={4} className="px-5" />
      ) : entries.length ? (
        <ul>
          {entries.map((entry, index) => {
            const Icon = entry.kind === "withdrawal" ? Banknote : Compass;
            return (
              <li
                key={entry.id}
                className={cn(
                  "animate-fade border-b border-line last:border-b-0",
                  stagger(index),
                )}
              >
                <NextLink
                  href={`/${locale}${entry.href}`}
                  className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-surface"
                >
                  <Icon
                    className="size-4 shrink-0 text-muted"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">
                      {entry.title}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {entry.meta} · {date(entry.at, locale)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {entry.kind === "withdrawal" ? (
                      <Money
                        micros={`-${entry.micros}`}
                        className="text-sm font-semibold text-ink"
                      />
                    ) : (
                      <Money
                        micros={entry.micros}
                        sign
                        gain={entry.status === "AVAILABLE"}
                        className="text-sm font-semibold"
                      />
                    )}
                    <Status
                      kind={
                        entry.kind === "withdrawal" ? "withdrawal" : "reward"
                      }
                      value={entry.status}
                      className="h-5 px-1.5 text-[11px]"
                    />
                  </div>
                </NextLink>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-start gap-3 p-5">
          <p className="text-sm text-muted">{t("empty")}</p>
        </div>
      )}
    </Card>
  );
}

/**
 * Tableau de bord : le solde et la progression d'abord, puis ce qu'on peut
 * faire tout de suite (missions en cours, objectifs, recommandations), et
 * enfin l'historique chiffré.
 */
export default function DashboardPage() {
  const t = useTranslations("member.dashboard");
  const locale = useLocale();
  const account = useAccount();
  const overview = useApi<Overview>("/users/me/overview");
  const month = monthBounds();
  const monthly = useApi<Series>(
    `/users/me/stats?range=custom&from=${month.from}&to=${month.to}`,
  );
  const data = overview.data;

  return (
    <>
      {overview.error && !data ? (
        <ErrorState
          error={overview.error}
          onRetry={overview.reload}
          className="mb-8"
        />
      ) : null}

      <WalletHero overview={data} account={account.data} monthly={monthly.data} />

      {/* Ce qui est en route, ce qui arrive, ce qui reste à débloquer. */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
        <InProgress />
        <Upcoming overview={data} />
        {/* Troisième bloc seul sur sa ligne entre lg et 2xl : il prend la largeur plutôt que d'y laisser un trou. */}
        <div className="grid lg:col-span-2 2xl:col-span-1">
          {data && account.data ? (
            <Goals overview={data} account={account.data} />
          ) : (
            <div className="h-[232px] animate-pulse rounded-lg border border-line bg-card" />
          )}
        </div>
      </div>

      <section className="animate-rise stagger-3 mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-bold tracking-[-0.01em] text-ink">
            {t("recommended.title")}
          </h2>
          <NextLink
            href={`/${locale}/app/missions`}
            className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-accent hover:underline"
          >
            {t("recommended.all")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </NextLink>
        </div>
        {data ? (
          data.recommended.length ? (
            <OfferGrid offers={data.recommended.slice(0, 3)} />
          ) : (
            <Empty icon={<Compass />} title={t("recommended.empty")} />
          )
        ) : (
          <OfferGridSkeleton count={3} />
        )}
      </section>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <Earnings />
        <Activity overview={overview} />
      </div>
    </>
  );
}

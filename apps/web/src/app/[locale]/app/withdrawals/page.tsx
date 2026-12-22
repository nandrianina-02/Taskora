"use client";

import { Button, Card } from "@taskora/ui";
import {
  Banknote,
  CircleCheck,
  CreditCard,
  Hourglass,
  Plus,
} from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { PageHeader, StatCard } from "@/components/app/page";
import { DataTable, Empty, Money, Status } from "@/components/app/data";
import { BlockerList, channelName } from "@/components/member/withdrawals";
import type { Blockers, WalletSummary, Withdrawals } from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";

type Row = Withdrawals["items"][number];

export default function WithdrawalsPage() {
  const t = useTranslations("member.withdrawals");
  const locale = useLocale();
  const router = useRouter();
  const { page, set } = useSearch();
  const blockers = useApi<Blockers>("/withdrawals/blockers");
  const list = useApi<Withdrawals>(`/withdrawals?page=${page}&perPage=20`, {
    keep: true,
  });
  const wallet = useApi<WalletSummary>("/wallet").data;
  const tDash = useTranslations("member.dashboard");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button asChild variant="secondary">
              <NextLink href={`/${locale}/app/withdrawals/methods`}>
                <CreditCard />
                {t("methods")}
              </NextLink>
            </Button>
            <Button asChild>
              <NextLink href={`/${locale}/app/withdrawals/new`}>
                <Plus />
                {t("new")}
              </NextLink>
            </Button>
          </>
        }
      />
      {blockers.data?.length ? (
        <div className="animate-rise mb-8">
          <BlockerList blockers={blockers.data} title={t("blockersTitle")} />
        </div>
      ) : null}
      {wallet ? (
        <div className="mb-8 grid gap-3 sm:grid-cols-3 sm:gap-4">
          <StatCard
            className="animate-rise"
            icon={Banknote}
            label={tDash("stats.available")}
            value={usd(wallet.availableMicros, locale)}
            tone="gain"
            href="/app/wallet"
          />
          <StatCard
            className="animate-rise stagger-1"
            icon={Hourglass}
            label={tDash("stats.withdrawals")}
            value={usd(wallet.lockedMicros, locale)}
            tone={wallet.withdrawalsOpen ? "highlight" : "default"}
            hint={tDash("stats.withdrawalsHint", {
              count: wallet.withdrawalsOpen,
            })}
          />
          <StatCard
            className="animate-rise stagger-2"
            icon={CircleCheck}
            label={tDash("withdrawn")}
            value={usd(wallet.withdrawnMicros, locale)}
          />
        </div>
      ) : null}
      <Card className="animate-rise stagger-2 px-5 pb-5 pt-2">
        <DataTable<Row>
          rows={list.data?.items}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          rowKey={(row) => row.id}
          onRowClick={(row) =>
            router.push(`/${locale}/app/withdrawals/${row.id}`)
          }
          empty={<Empty icon={<Banknote />} title={t("empty")} />}
          pagination={
            list.data
              ? {
                  page: list.data.page,
                  perPage: list.data.perPage,
                  total: list.data.total,
                  onPage: (next) => set({ page: next }, { keepPage: true }),
                }
              : undefined
          }
          columns={[
            {
              key: "reference",
              header: t("columns.reference"),
              cell: (row) => (
                <NextLink
                  href={`/${locale}/app/withdrawals/${row.id}`}
                  className="font-mono text-xs text-accent hover:underline"
                  onClick={(event) => event.stopPropagation()}
                >
                  {row.reference}
                </NextLink>
              ),
            },
            {
              key: "date",
              header: t("columns.date"),
              cell: (row) => (
                <span className="whitespace-nowrap">
                  {date(row.createdAt, locale)}
                </span>
              ),
              className: "hidden sm:table-cell",
            },
            {
              key: "method",
              header: t("columns.method"),
              cell: (row) => channelName(row.channel, locale),
              className: "hidden md:table-cell",
            },
            {
              key: "amount",
              header: t("columns.amount"),
              align: "right",
              cell: (row) => (
                <Money micros={row.amountMicros} className="font-medium" />
              ),
            },
            {
              key: "receive",
              header: t("columns.receive"),
              align: "right",
              cell: (row) => (
                <span className="tabular whitespace-nowrap">{`${row.payoutAmount} ${row.payoutCurrency}`}</span>
              ),
              className: "hidden lg:table-cell",
            },
            {
              key: "status",
              header: t("columns.status"),
              cell: (row) => <Status kind="withdrawal" value={row.status} />,
            },
          ]}
        />
      </Card>
    </>
  );
}

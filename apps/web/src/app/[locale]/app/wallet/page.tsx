"use client";

import {
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  DialogContent,
  Input,
  Select,
  Skeleton,
  cn,
} from "@taskora/ui";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Download,
  FileDown,
  Receipt,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Details, PageHeader } from "@/components/app/page";
import { Balance } from "@/components/member/dashboard";
import { useAccount } from "@/components/member/shell";
import {
  DataTable,
  Empty,
  ErrorState,
  Money,
  RowsSkeleton,
  Status,
} from "@/components/app/data";
import type { Transaction, Transactions, WalletSummary } from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";

type Row = Transactions["items"][number];

// Opérations qui peuvent toucher le compte d'un membre ; les autres types du registre sont internes.
const TYPES = [
  "REWARD_HOLD",
  "REWARD_RELEASE",
  "REWARD_CANCEL",
  "REWARD_REVERSAL",
  "BONUS",
  "REFERRAL_BONUS",
  "WITHDRAWAL_RESERVE",
  "WITHDRAWAL_PAYMENT",
  "WITHDRAWAL_REFUND",
  "ADJUSTMENT",
] as const;
const BALANCES = ["available", "pending", "locked"] as const;
const FILTERS = ["type", "status", "from", "to", "reference"];

type Nature = "credit" | "debit" | "pending";

/**
 * Nature d'une opération pour le membre : ce qui entre dans le solde
 * disponible est un crédit, ce qui en sort un débit ; ce qui ne touche que
 * les soldes en attente ou réservés reste « en attente ».
 */
function natureOf(row: Pick<Row, "availableMicros">): Nature {
  const available = BigInt(row.availableMicros);
  return available > 0n ? "credit" : available < 0n ? "debit" : "pending";
}
const NATURES: Record<
  Nature,
  {
    icon: LucideIcon;
    tone: "success" | "neutral" | "highlight";
    amount: string;
  }
> = {
  credit: { icon: ArrowDownLeft, tone: "success", amount: "text-gain" },
  debit: { icon: ArrowUpRight, tone: "neutral", amount: "text-ink" },
  pending: { icon: Clock, tone: "highlight", amount: "text-highlight" },
};

function NatureBadge({ row }: { row: Row }) {
  const t = useTranslations("member.wallet.nature");
  const nature = natureOf(row);
  const { icon: Icon, tone } = NATURES[nature];
  return (
    <Badge tone={tone}>
      <Icon aria-hidden="true" />
      {t(nature)}
    </Badge>
  );
}

/** Effet d'une opération sur chacun des soldes : un transfert interne se lit sans calcul. */
function Movement({
  row,
}: {
  row: Pick<Row, "availableMicros" | "pendingMicros" | "lockedMicros">;
}) {
  const t = useTranslations("member.wallet.balances");
  const locale = useLocale();
  const parts = (
    [
      ["available", row.availableMicros],
      ["pending", row.pendingMicros],
      ["locked", row.lockedMicros],
    ] as const
  ).filter(([, value]) => value !== "0");
  if (!parts.length) return <span className="text-muted">—</span>;
  return (
    <span className="flex flex-col gap-0.5 text-[13px]">
      {parts.map(([kind, value]) => (
        <span key={kind} className="whitespace-nowrap">
          <span className="text-muted">{t(kind)}</span>{" "}
          <span className="tabular text-ink-2">
            {usd(value, locale, { sign: true })}
          </span>
        </span>
      ))}
    </span>
  );
}

function TransactionDialog({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("member.wallet.detail");
  const tKinds = useTranslations("member.wallet.kinds");
  const tLedger = useTranslations("ledger");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const detail = useApi<Transaction>(id ? `/wallet/transactions/${id}` : null);
  const data = detail.data;
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        wide
        title={
          data ? t("title", { reference: data.reference }) : tCommon("loading")
        }
        closeLabel={tCommon("close")}
      >
        {detail.error && !data ? (
          <ErrorState error={detail.error} onRetry={detail.reload} />
        ) : !data ? (
          <RowsSkeleton rows={4} />
        ) : (
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div>
                <p className="text-sm text-ink">
                  {tLedger.has(data.type) ? tLedger(data.type) : data.type}
                </p>
                <p className="text-[13px] text-muted">
                  {date(data.createdAt, locale, "long")}
                </p>
              </div>
              <Money
                micros={data.amountMicros}
                sign
                gain
                className="font-display text-2xl font-bold"
              />
            </div>
            {data.description ? (
              <p className="text-sm text-ink-2">{data.description}</p>
            ) : null}
            {data.reward ? (
              <Details
                rows={[
                  {
                    label: t("mission"),
                    value: data.reward.goalName
                      ? `${data.reward.title} · ${data.reward.goalName}`
                      : data.reward.title,
                  },
                  { label: t("partner"), value: data.reward.partner },
                  {
                    label: t("conversion"),
                    value: (
                      <span className="font-mono text-xs">
                        {data.reward.conversionReference}
                      </span>
                    ),
                  },
                  {
                    label: t("occurred"),
                    value: date(data.reward.occurredAt, locale),
                  },
                  {
                    label: tCommon("status"),
                    value: <Status kind="reward" value={data.reward.status} />,
                  },
                  {
                    label: t("gross"),
                    value: <Money micros={data.reward.grossMicros} />,
                    hidden: data.reward.internal,
                  },
                  {
                    label: t("user"),
                    value: <Money micros={data.reward.userMicros} gain />,
                  },
                  {
                    label: t("bonus"),
                    value: <Money micros={data.reward.bonusMicros} />,
                    hidden: data.reward.bonusMicros === "0",
                  },
                  {
                    label: t("reserve"),
                    value: <Money micros={data.reward.reserveMicros} />,
                    hidden: data.reward.internal,
                  },
                  {
                    label: t("margin"),
                    value: <Money micros={data.reward.commissionMicros} />,
                    hidden: data.reward.internal,
                  },
                ]}
              />
            ) : null}
            {data.withdrawal ? (
              <Details
                rows={[
                  {
                    label: t("withdrawal"),
                    value: (
                      <NextLink
                        href={`/${locale}/app/withdrawals/${data.withdrawal.id}`}
                        className="font-mono text-xs text-accent hover:underline"
                      >
                        {data.withdrawal.reference}
                      </NextLink>
                    ),
                  },
                  {
                    label: tCommon("status"),
                    value: (
                      <Status
                        kind="withdrawal"
                        value={data.withdrawal.status}
                      />
                    ),
                  },
                  {
                    label: t("fee"),
                    value: <Money micros={data.withdrawal.feeMicros} />,
                  },
                  {
                    label: t("net"),
                    value: <Money micros={data.withdrawal.netMicros} />,
                  },
                  {
                    label: t("payout"),
                    value: `${data.withdrawal.payoutAmount} ${data.withdrawal.payoutCurrency}`,
                  },
                  {
                    label: t("destination"),
                    value: (
                      <span className="font-mono text-xs">
                        {data.withdrawal.destinationMask}
                      </span>
                    ),
                  },
                ]}
              />
            ) : null}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">
                {t("after")}
              </h3>
              <Details
                rows={data.balancesAfter.map((balance) => ({
                  label: tKinds.has(
                    balance.kind as Parameters<typeof tKinds>[0],
                  )
                    ? tKinds(balance.kind as Parameters<typeof tKinds>[0])
                    : balance.kind,
                  value: <Money micros={balance.balanceMicros} />,
                }))}
              />
            </div>
            <div>
              <Button asChild variant="secondary">
                <a
                  href={`/api/v1/wallet/transactions/${data.id}/receipt`}
                  download
                >
                  <Receipt />
                  {t("receipt")}
                </a>
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Filters() {
  const t = useTranslations("member.wallet");
  const tLedger = useTranslations("ledger");
  const tCommon = useTranslations("common");
  const { get, set, params } = useSearch();
  const [reference, setReference] = useState(get("reference"));
  const active = FILTERS.some((key) => params.has(key));
  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_1fr_auto] lg:items-end">
      <Select
        aria-label={t("filters.type")}
        value={get("type")}
        onChange={(event) => set({ type: event.target.value })}
      >
        <option value="">{t("filters.allTypes")}</option>
        {TYPES.map((type) => (
          <option key={type} value={type}>
            {tLedger(type)}
          </option>
        ))}
      </Select>
      <Select
        aria-label={t("filters.balance")}
        value={get("status")}
        onChange={(event) => set({ status: event.target.value })}
      >
        <option value="">{t("filters.allBalances")}</option>
        {BALANCES.map((balance) => (
          <option key={balance} value={balance}>
            {t(`balances.${balance}`)}
          </option>
        ))}
      </Select>
      <Input
        type="date"
        aria-label={t("filters.from")}
        value={get("from")}
        max={get("to") || undefined}
        onChange={(event) => set({ from: event.target.value })}
        className="lg:w-40"
      />
      <Input
        type="date"
        aria-label={t("filters.to")}
        value={get("to")}
        min={get("from") || undefined}
        onChange={(event) => set({ to: event.target.value })}
        className="lg:w-40"
      />
      <form
        role="search"
        className="relative"
        onSubmit={(event) => {
          event.preventDefault();
          set({ reference: reference.trim() });
        }}
      >
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <Input
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder={t("filters.reference")}
          aria-label={t("filters.reference")}
          className="pl-9"
          maxLength={60}
        />
      </form>
      {active ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setReference("");
            set({
              type: null,
              status: null,
              from: null,
              to: null,
              reference: null,
            });
          }}
        >
          <X />
          {tCommon("reset")}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Bandeau du portefeuille : le disponible en grand (il défile à l'arrivée),
 * puis la répartition des trois soldes sur une barre, pour voir d'un coup
 * d'œil ce qui est retirable, ce qui attend le partenaire et ce qui part.
 */
function WalletBanner({ wallet }: { wallet: WalletSummary | undefined }) {
  const account = useAccount();
  const t = useTranslations("member.wallet");
  const tDash = useTranslations("member.dashboard");
  const locale = useLocale();
  const parts = [
    { key: "available", label: t("availableNow"), value: Number(wallet?.availableMicros ?? 0), bar: "bg-gain" },
    { key: "pending", label: tDash("pending"), value: Number(wallet?.pendingMicros ?? 0), bar: "bg-highlight" },
    { key: "locked", label: tDash("locked"), value: Number(wallet?.lockedMicros ?? 0), bar: "bg-violet" },
  ];
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  return (
    <section
      className="dark animate-rise mb-8 overflow-hidden rounded-xl bg-night text-night-ink"
      style={{ backgroundImage: "radial-gradient(40% 90% at 90% 0%, color-mix(in oklab, var(--gain) 18%, transparent), transparent 70%)" }}
    >
      <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-14">
        <div>
          <p className="text-sm font-medium text-night-muted">{t("availableNow")}</p>
          {wallet && account.data ? (
            <Balance account={account.data.id} micros={wallet.availableMicros} className="tabular mt-2 block font-display text-5xl font-bold tracking-tight text-night-ink" />
          ) : (
            <Skeleton className="mt-2 h-12 w-48 bg-night-2" />
          )}
          <p className="mt-2 text-[13px] text-night-muted">{t("availableHint")}</p>
          <Button asChild size="lg" className="mt-6">
            <NextLink href={`/${locale}/app/withdrawals/new`}>
              {t("withdraw")}
              <ArrowRight />
            </NextLink>
          </Button>
        </div>
        <div className="flex flex-col justify-center">
          <p className="text-sm font-medium text-night-muted">{t("split")}</p>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-night-2" role="img" aria-label={parts.map((part) => `${part.label} ${usd(part.value, locale)}`).join(", ")}>
            {total > 0
              ? parts.map((part) => (part.value > 0 ? <span key={part.key} className={cn("animate-fill h-full border-r-2 border-night last:border-r-0", part.bar)} style={{ width: `${(part.value / total) * 100}%` }} /> : null))
              : null}
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-4">
            {parts.map((part) => (
              <div key={part.key} className="min-w-0">
                <dt className="flex items-center gap-1.5 truncate text-xs text-night-muted">
                  <span className={cn("size-2 shrink-0 rounded-full", part.bar)} aria-hidden="true" />
                  {part.label}
                </dt>
                <dd className="tabular mt-1 font-display text-lg font-semibold text-night-ink">{wallet ? usd(part.value, locale) : "—"}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 border-t border-night-2 pt-4 text-[13px] text-night-muted">
            {wallet ? t("totals", { earned: usd(wallet.earnedMicros, locale), withdrawn: usd(wallet.withdrawnMicros, locale) }) : null}
          </p>
        </div>
      </div>
    </section>
  );
}

export default function WalletPage() {
  const t = useTranslations("member.wallet");
  const tLedger = useTranslations("ledger");
  const locale = useLocale();
  const { params, page, set } = useSearch();
  const [open, setOpen] = useState<string | null>(null);
  const summary = useApi<WalletSummary>("/wallet");
  const filters = apiQuery(params, FILTERS);
  const list = useApi<Transactions>(
    `/wallet/transactions${apiQuery(params, FILTERS, { page, perPage: 25 })}`,
    { keep: true },
  );
  const wallet = summary.data;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button asChild variant="secondary">
            <a href={`/api/v1/wallet/transactions/export${filters}`} download>
              <FileDown />
              {t("export")}
            </a>
          </Button>
        }
      />
      {summary.error && !wallet ? (
        <ErrorState
          error={summary.error}
          onRetry={summary.reload}
          className="mb-10"
        />
      ) : (
        <WalletBanner wallet={wallet} />
      )}

      <Card className="animate-rise stagger-1">
        <CardHeader title={t("history")} />
        <div className="px-5 pt-5">
          <Filters />
        </div>
        <div
          className={cn(
            "px-5 pb-5 transition-opacity",
            list.stale && "opacity-50",
          )}
        >
          <DataTable<Row>
            rows={list.data?.items}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            rowKey={(row) => row.id}
            onRowClick={(row) => setOpen(row.id)}
            empty={<Empty icon={<Download />} title={t("empty")} />}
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
                key: "date",
                header: t("columns.date"),
                cell: (row) => (
                  <span className="whitespace-nowrap text-ink-2">
                    {date(row.createdAt, locale)}
                  </span>
                ),
                className: "hidden sm:table-cell",
              },
              {
                key: "operation",
                header: t("columns.operation"),
                cell: (row) => (
                  <span className="block min-w-0">
                    <span className="block font-medium text-ink">
                      {tLedger.has(row.type) ? tLedger(row.type) : row.type}
                    </span>
                    {row.description ? (
                      <span className="block max-w-sm truncate text-[13px] text-muted">
                        {row.description}
                      </span>
                    ) : null}
                    <span className="block text-xs text-muted sm:hidden">
                      {date(row.createdAt, locale)}
                    </span>
                  </span>
                ),
              },
              {
                key: "type",
                header: t("columns.type"),
                cell: (row) => <NatureBadge row={row} />,
                className: "hidden md:table-cell",
              },
              {
                key: "reference",
                header: t("columns.reference"),
                cell: (row) => (
                  <span className="font-mono text-xs">{row.reference}</span>
                ),
                className: "hidden xl:table-cell",
              },
              {
                key: "balance",
                header: t("columns.balance"),
                cell: (row) => <Movement row={row} />,
                className: "hidden lg:table-cell",
              },
              {
                key: "amount",
                header: t("columns.amount"),
                align: "right",
                cell: (row) => (
                  <Money
                    micros={row.amountMicros}
                    sign
                    className={cn(
                      "font-semibold",
                      NATURES[natureOf(row)].amount,
                    )}
                  />
                ),
              },
            ]}
          />
        </div>
      </Card>
      <TransactionDialog id={open} onClose={() => setOpen(null)} />
    </>
  );
}

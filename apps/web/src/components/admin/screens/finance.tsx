"use client";

import { Badge, Button, cn } from "@taskora/ui";
import { CATEGORY_CODES, DESTINATION_TYPES } from "@taskora/shared";
import { adjustmentSchema, campaignSchema, exchangeRateSchema, payoutChannelCreateSchema, payoutChannelSchema, rewardRuleSchema, settlementSchema, treasurySchema } from "@taskora/validation";
import { Check, CircleCheck, CircleDashed, Coins, Landmark, Megaphone, Percent, Plus, Scale, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { Block, Details, Metric, Metrics, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { date, percent } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction } from "../form-dialog";
import {
  AreaField,
  CheckField,
  ChoiceFilter,
  DateTimeField,
  Filters,
  FormGrid,
  ListField,
  Mono,
  Person,
  SearchFilter,
  SelectField,
  SubNav,
  TextField,
  When,
  microsToInput,
  useList,
  useStatusOptions,
} from "../kit";
import type { AdjustmentRow, Campaigns, ChannelRow, Channels, LedgerRow, Rates, Rules, Settlements, Treasury } from "../types";
import { usePartnerOptions } from "./offers";

/* --- Cadre commun ---------------------------------------------------------- */

function FinanceFrame({ title, description, actions, children }: { title: string; description: string; actions?: ReactNode; children: ReactNode }) {
  const t = useTranslations("admin.finance.tabs");
  const session = useSession();
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <SubNav
        items={[
          { href: "/finance", label: t("treasury"), exact: true },
          { href: "/finance/settlements", label: t("settlements") },
          { href: "/finance/adjustments", label: t("adjustments"), hidden: !session.can("wallets.read") },
          { href: "/finance/ledger", label: t("ledger"), hidden: !session.can("wallets.read") },
          { href: "/finance/rates", label: t("rates") },
          { href: "/finance/rules", label: t("rules") },
          { href: "/finance/campaigns", label: t("campaigns") },
          { href: "/finance/channels", label: t("channels") },
        ]}
      />
      {children}
    </>
  );
}

const bps = (value: number, locale: string) => percent(value, locale);

/* --- Trésorerie (CDC 17.2) ------------------------------------------------- */

export function TreasuryScreen() {
  const t = useTranslations("admin.finance.treasury");
  const locale = useLocale();
  const session = useSession();
  const { data, error, reload } = useApi<Treasury>("/admin/finance/treasury");
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={session.can("finance.manage") ? <TreasuryDialog /> : null}>
      {error && !data ? <ErrorState error={error} onRetry={reload} /> : null}
      {!data && !error ? <RowsSkeleton rows={8} /> : null}
      {data ? (
        <div className="flex flex-col gap-12">
          <Metrics>
            <Metric label={t("cash")} value={<Money micros={data.cash} />} />
            <Metric label={t("owed")} value={<Money micros={BigInt(data.owedAvailable) + BigInt(data.owedLocked)} />} hint={<>{t("owedHint")} <Money micros={data.owedPending} /></>} />
            <Metric label={t("coverage")} value={data.coverageBps === null ? "—" : bps(data.coverageBps, locale)} hint={t("coverageHint")} />
            <Metric label={t("commission")} value={<Money micros={data.commission} />} tone="gain" />
            <Metric label={t("variance")} value={<Money micros={data.variance} className={BigInt(data.variance) !== 0n ? "text-danger" : undefined} />} hint={BigInt(data.variance) !== 0n ? t("varianceHint") : t("balanced")} />
          </Metrics>
          <div className="grid gap-12 lg:grid-cols-2">
            <Block title={t("liabilities")} description={t("liabilitiesHint")}>
              <Details
                rows={[
                  { label: t("owedAvailable"), value: <Money micros={data.owedAvailable} /> },
                  { label: t("owedLocked"), value: <Money micros={data.owedLocked} /> },
                  { label: t("owedPending"), value: <Money micros={data.owedPending} /> },
                  { label: t("reserve"), value: <Money micros={data.reserve} /> },
                  { label: t("reserveUnconfirmed"), value: <Money micros={data.reserveUnconfirmed} /> },
                ]}
              />
            </Block>
            <Block title={t("assets")} description={t("assetsHint")}>
              <Details
                rows={[
                  { label: t("cash"), value: <Money micros={data.cash} /> },
                  { label: t("capital"), value: <Money micros={data.capital} /> },
                  { label: t("receivable"), value: <Money micros={data.receivable} /> },
                  { label: t("unconfirmed"), value: <Money micros={data.unconfirmed} /> },
                  { label: t("commissionUnconfirmed"), value: <Money micros={data.commissionUnconfirmed} /> },
                ]}
              />
            </Block>
          </div>
          <Block title={t("costs")}>
            <Details
              rows={[
                { label: t("fees"), value: <Money micros={data.fees} /> },
                { label: t("payoutCosts"), value: <Money micros={data.payoutCosts} /> },
                { label: t("promotions"), value: <Money micros={data.promotions} /> },
                { label: t("tasks"), value: <Money micros={data.tasks} /> },
                { label: t("adjustments"), value: <Money micros={data.adjustments} /> },
              ]}
            />
          </Block>
        </div>
      ) : null}
    </FinanceFrame>
  );
}

function TreasuryDialog() {
  const t = useTranslations("admin.finance.treasury");
  return (
    <FormDialog
      trigger={
        <Button>
          <Landmark />
          {t("record")}
        </Button>
      }
      title={t("record")}
      description={t("recordHint")}
      schema={treasurySchema}
      defaults={{ kind: "CAPITAL_IN", amount: "", reason: "", reference: "" }}
      onSubmit={(values) => api("/admin/finance/treasury", { method: "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/finance"
    >
      {(form) => (
        <>
          <SelectField form={form} name="kind" label={t("kind")} options={(["CAPITAL_IN", "CAPITAL_OUT", "PAYOUT_COST"] as const).map((value) => ({ value, label: t(`kinds.${value}`) }))} />
          <FormGrid>
            <TextField form={form} name="amount" label={t("amountUsd")} />
            <TextField form={form} name="reference" label={t("reference")} hint={t("referenceHint")} />
          </FormGrid>
          <AreaField form={form} name="reason" label={t("reason")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Versements des partenaires (CDC 17.2) --------------------------------- */

export function SettlementsScreen() {
  const t = useTranslations("admin.finance.settlements");
  const session = useSession();
  const { data, error, loading, reload } = useApi<Settlements>("/admin/finance/settlements");
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={session.can("finance.manage") ? <SettlementDialog /> : null}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<Coins />} title={t("empty")} />}
        columns={[
          { key: "partner", header: t("partner"), cell: (row) => <span className="font-medium text-ink">{row.partner.name}</span> },
          { key: "period", header: t("period"), cell: (row) => <span className="text-[13px] text-ink-2"><When value={row.periodStart} style="day" /> – <When value={row.periodEnd} style="day" /></span> },
          { key: "ref", header: t("reference"), cell: (row) => <Mono>{row.reference}</Mono> },
          { key: "expected", header: t("expected"), align: "right", cell: (row) => <Money micros={row.expectedMicros} className="text-muted" /> },
          { key: "received", header: t("received"), align: "right", cell: (row) => <Money micros={row.receivedMicros} /> },
          {
            key: "gap",
            header: t("gap"),
            align: "right",
            cell: (row) => {
              const gap = BigInt(row.receivedMicros) - BigInt(row.expectedMicros);
              return <Money micros={gap} sign className={gap < 0n ? "text-danger" : undefined} />;
            },
          },
          { key: "date", header: t("receivedAt"), cell: (row) => <When value={row.receivedAt} style="day" /> },
        ]}
      />
    </FinanceFrame>
  );
}

function SettlementDialog() {
  const t = useTranslations("admin.finance.settlements");
  const partners = usePartnerOptions();
  return (
    <FormDialog
      wide
      trigger={
        <Button>
          <Plus />
          {t("record")}
        </Button>
      }
      title={t("record")}
      description={t("recordHint")}
      schema={settlementSchema}
      defaults={{ partnerId: "", periodStart: "", periodEnd: "", received: "", expected: "", reference: "", receivedAt: "", note: "" }}
      onSubmit={(values) => api("/admin/finance/settlements", { method: "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/finance"
    >
      {(form) => (
        <>
          <SelectField form={form} name="partnerId" label={t("partner")} options={[{ value: "", label: t("choosePartner") }, ...partners]} />
          <FormGrid className="lg:grid-cols-3">
            <TextField form={form} name="periodStart" label={t("periodStart")} type="date" />
            <TextField form={form} name="periodEnd" label={t("periodEnd")} type="date" />
            <TextField form={form} name="receivedAt" label={t("receivedAt")} type="date" />
            <TextField form={form} name="expected" label={t("expectedUsd")} />
            <TextField form={form} name="received" label={t("receivedUsd")} />
            <TextField form={form} name="reference" label={t("reference")} />
          </FormGrid>
          <AreaField form={form} name="note" label={t("note")} optional rows={2} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Ajustements (CDC 17.4) : proposés par une personne, décidés par une autre */

export function AdjustmentsScreen() {
  const t = useTranslations("admin.finance.adjustments");
  const session = useSession();
  const { attempt } = useAdminAction();
  const list = useList<AdjustmentRow>("/admin/finance/adjustments", ["status"]);
  const decide = (row: AdjustmentRow, approve: boolean, note: string) =>
    attempt(() => api(`/admin/finance/adjustments/${row.id}/decision`, { method: "POST", body: { approve, note: note || undefined } }), { success: approve ? t("approved") : t("rejected"), refresh: ["/admin/finance/adjustments", "/admin/queues"] });
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={session.can("adjustments.request") ? <AdjustmentDialog /> : null}>
      <Filters>
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("adjustment", ["PENDING_APPROVAL", "APPROVED", "REJECTED"])} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        pagination={list.pagination}
        empty={<Empty icon={<Scale />} title={t("empty")} />}
        columns={[
          { key: "user", header: t("member"), cell: (row) => <Person user={row.user} /> },
          { key: "amount", header: t("amount"), align: "right", cell: (row) => <Money micros={row.amountMicros} sign gain /> },
          { key: "reason", header: t("reason"), cell: (row) => <span className="line-clamp-2 max-w-sm text-[13px] text-ink-2">{row.reason}</span> },
          {
            key: "people",
            header: t("people"),
            cell: (row) => (
              <span className="flex flex-col text-xs text-muted">
                <span>{t("requestedBy", { email: row.requestedByEmail ?? "—" })}</span>
                {row.decidedByEmail ? <span>{t("decidedBy", { email: row.decidedByEmail })}</span> : null}
                {row.decisionNote ? <span className="text-ink-2">{row.decisionNote}</span> : null}
              </span>
            ),
          },
          { key: "status", header: t("status"), cell: (row) => <Status kind="adjustment" value={row.status} /> },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
          {
            key: "actions",
            header: <span className="sr-only">{t("actions")}</span>,
            align: "right",
            cell: (row) =>
              row.status === "PENDING_APPROVAL" && session.can("adjustments.approve") && row.requestedBy !== session.userId ? (
                <span className="flex justify-end gap-1">
                  <ConfirmAction
                    trigger={
                      <Button size="sm" variant="secondary">
                        <Check />
                        {t("approve")}
                      </Button>
                    }
                    title={t("approveTitle")}
                    description={t("approveHint")}
                    confirmLabel={t("approve")}
                    reason
                    reasonLabel={t("note")}
                    onConfirm={(note) => decide(row, true, note)}
                  />
                  <ConfirmAction
                    trigger={
                      <Button size="sm" variant="ghost">
                        <X />
                        {t("reject")}
                      </Button>
                    }
                    title={t("rejectTitle")}
                    confirmLabel={t("reject")}
                    danger
                    reason
                    reasonRequired
                    reasonLabel={t("note")}
                    onConfirm={(note) => decide(row, false, note)}
                  />
                </span>
              ) : row.status === "PENDING_APPROVAL" && row.requestedBy === session.userId ? (
                <span className="text-xs text-muted">{t("waitingOther")}</span>
              ) : null,
          },
        ]}
      />
    </FinanceFrame>
  );
}

function AdjustmentDialog() {
  const t = useTranslations("admin.finance.adjustments");
  const { get } = useSearch();
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus />
          {t("propose")}
        </Button>
      }
      title={t("propose")}
      description={t("proposeHint")}
      schema={adjustmentSchema}
      defaults={{ userId: get("userId"), amount: "", reason: "" }}
      onSubmit={(values) => api("/admin/finance/adjustments", { method: "POST", body: values })}
      submitLabel={t("submit")}
      success={t("proposed")}
      refresh={["/admin/finance/adjustments", "/admin/queues"]}
    >
      {(form) => (
        <>
          <TextField form={form} name="userId" label={t("userId")} hint={t("userIdHint")} />
          <TextField form={form} name="amount" label={t("amountUsd")} hint={t("amountHint")} />
          <AreaField form={form} name="reason" label={t("reasonField")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Registre en partie double (CDC 17.1) ---------------------------------- */

export function LedgerScreen() {
  const t = useTranslations("admin.finance.ledger");
  const tType = useTranslations("ledger");
  const list = useList<LedgerRow>("/admin/finance/ledger", ["q", "type"]);
  const typeLabel = (type: string) => (tType.has(type as Parameters<typeof tType>[0]) ? tType(type as Parameters<typeof tType>[0]) : type);
  const types = ["REWARD_HOLD", "REWARD_RELEASE", "REWARD_CANCEL", "REWARD_REVERSAL", "BONUS", "REFERRAL_BONUS", "WITHDRAWAL_RESERVE", "WITHDRAWAL_PAYMENT", "WITHDRAWAL_REFUND", "PARTNER_SETTLEMENT", "ADJUSTMENT", "PAYOUT_COST", "TREASURY"];
  return (
    <FinanceFrame title={t("title")} description={t("description")}>
      <Filters>
        <SearchFilter label={t("search")} />
        <ChoiceFilter label={t("type")} name="type" options={types.map((value) => ({ value, label: typeLabel(value) }))} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        pagination={list.pagination}
        empty={<Empty icon={<Scale />} title={t("empty")} />}
        columns={[
          {
            key: "type",
            header: t("operation"),
            cell: (row) => (
              <span className="flex max-w-xs flex-col">
                <span className="text-ink">{typeLabel(row.type)}</span>
                <Mono className="text-xs">{row.reference}</Mono>
                {row.description ? <span className="truncate text-xs text-muted">{row.description}</span> : null}
              </span>
            ),
          },
          {
            key: "entries",
            header: t("entries"),
            cell: (row) => (
              <ul className="flex min-w-64 flex-col gap-0.5">
                {row.entries.map((entry) => (
                  <li key={entry.id} className="flex justify-between gap-4 text-[13px]">
                    <Mono className="text-xs">{entry.account.code}</Mono>
                    <span className={cn("tabular", entry.direction === "DEBIT" ? "text-ink-2" : "text-ink")}>
                      {entry.direction === "DEBIT" ? t("debit") : t("credit")} <Money micros={entry.amountMicros} />
                    </span>
                  </li>
                ))}
              </ul>
            ),
          },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
        ]}
      />
    </FinanceFrame>
  );
}

/* --- Taux de change (CDC 17.3) --------------------------------------------- */

export function RatesScreen() {
  const t = useTranslations("admin.finance.rates");
  const session = useSession();
  const { data, error, loading, reload } = useApi<Rates>("/admin/finance/rates");
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={session.can("finance.manage") ? <RateDialog /> : null}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<Percent />} title={t("empty")} />}
        columns={[
          { key: "pair", header: t("pair"), cell: (row) => <span className="font-medium text-ink">{row.base} / {row.quote}</span> },
          { key: "rate", header: t("rate"), align: "right", cell: (row) => <span className="tabular">{row.rate}</span> },
          { key: "source", header: t("source"), cell: (row) => (row.manual ? <Badge tone="warning">{t("manual")}</Badge> : <span className="text-[13px] text-ink-2">{row.source}</span>) },
          { key: "date", header: t("fetchedAt"), cell: (row) => <When value={row.fetchedAt} /> },
        ]}
      />
    </FinanceFrame>
  );
}

function RateDialog() {
  const t = useTranslations("admin.finance.rates");
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus />
          {t("set")}
        </Button>
      }
      title={t("set")}
      description={t("setHint")}
      schema={exchangeRateSchema}
      defaults={{ quote: "", rate: "", reason: "" }}
      onSubmit={(values) => api("/admin/finance/rates", { method: "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/finance/rates"
    >
      {(form) => (
        <>
          <FormGrid>
            <TextField form={form} name="quote" label={t("quote")} hint={t("quoteHint")} />
            <TextField form={form} name="rate" label={t("rate")} hint={t("rateHint")} />
          </FormGrid>
          <AreaField form={form} name="reason" label={t("reason")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Règles de répartition (CDC 8.1) --------------------------------------- */

export function RulesScreen() {
  const t = useTranslations("admin.finance.rules");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const session = useSession();
  const { data, error, loading, reload } = useApi<Rules>("/admin/finance/rules");
  const canEdit = session.can("settings.financial");
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={canEdit ? <RuleDialog /> : null}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<Scale />} title={t("empty")} />}
        columns={[
          { key: "label", header: t("label"), cell: (row) => <span className="font-medium text-ink">{row.label}</span> },
          {
            key: "scope",
            header: t("scope"),
            cell: (row) => (
              <span className="text-[13px] text-ink-2">
                {[row.partner?.name, row.categoryCode ? tCategory(row.categoryCode as (typeof CATEGORY_CODES)[number]) : null, row.offerId ? t("oneMission") : null].filter(Boolean).join(" · ") || t("general")}
              </span>
            ),
          },
          { key: "user", header: t("userShare"), align: "right", cell: (row) => <span className="tabular">{bps(row.userBps, locale)}</span> },
          { key: "reserve", header: t("reserveShare"), align: "right", cell: (row) => <span className="tabular">{bps(row.reserveBps, locale)}</span> },
          {
            key: "bounds",
            header: t("bounds"),
            cell: (row) => (
              <span className="text-[13px] text-ink-2">
                {row.fixedUserMicros ? t("fixed", { amount: microsToInput(row.fixedUserMicros) }) : [row.minUserMicros ? t("min", { amount: microsToInput(row.minUserMicros) }) : null, row.maxUserMicros ? t("max", { amount: microsToInput(row.maxUserMicros) }) : null].filter(Boolean).join(" · ") || "—"}
              </span>
            ),
          },
          { key: "period", header: t("period"), cell: (row) => <span className="text-[13px] text-ink-2">{row.startsAt || row.endsAt ? `${date(row.startsAt, locale, "day")} – ${date(row.endsAt, locale, "day")}` : t("always")}</span> },
          { key: "active", header: t("state"), cell: (row) => (row.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("inactive")}</Badge>) },
          { key: "edit", header: <span className="sr-only">{t("edit")}</span>, align: "right", cell: (row) => (canEdit ? <RuleDialog rule={row} /> : null) },
        ]}
      />
    </FinanceFrame>
  );
}

type RuleForm = UseFormReturn<z.input<typeof rewardRuleSchema>, unknown, z.output<typeof rewardRuleSchema>>;

function RuleDialog({ rule }: { rule?: Rules[number] }) {
  const t = useTranslations("admin.finance.rules");
  return (
    <FormDialog
      wide
      trigger={
        rule ? (
          <Button size="sm" variant="ghost">
            {t("edit")}
          </Button>
        ) : (
          <Button>
            <Plus />
            {t("create")}
          </Button>
        )
      }
      title={rule ? t("editTitle") : t("create")}
      description={t("dialogHint")}
      schema={rewardRuleSchema}
      defaults={{
        label: rule?.label ?? "",
        partnerId: rule?.partnerId ?? null,
        categoryCode: (rule?.categoryCode as (typeof CATEGORY_CODES)[number] | null) ?? null,
        offerId: rule?.offerId ?? null,
        userBps: rule?.userBps ?? 7000,
        reserveBps: rule?.reserveBps ?? 500,
        fixedUser: rule?.fixedUserMicros ? microsToInput(rule.fixedUserMicros) : null,
        minUser: rule?.minUserMicros ? microsToInput(rule.minUserMicros) : null,
        maxUser: rule?.maxUserMicros ? microsToInput(rule.maxUserMicros) : null,
        startsAt: rule?.startsAt ?? null,
        endsAt: rule?.endsAt ?? null,
        active: rule?.active ?? true,
        reason: "",
      }}
      onSubmit={(values) => api(rule ? `/admin/finance/rules/${rule.id}` : "/admin/finance/rules", { method: rule ? "PUT" : "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/finance/rules"
    >
      {(form) => <RuleFields form={form} />}
    </FormDialog>
  );
}

function RuleFields({ form }: { form: RuleForm }) {
  const t = useTranslations("admin.finance.rules");
  const tCategory = useTranslations("categories");
  const partners = usePartnerOptions();
  return (
    <>
      <TextField form={form} name="label" label={t("label")} />
      <FormGrid className="lg:grid-cols-3">
        <SelectField form={form} name="partnerId" label={t("partner")} options={partners} empty={t("anyPartner")} />
        <SelectField form={form} name="categoryCode" label={t("category")} options={CATEGORY_CODES.map((code) => ({ value: code, label: tCategory(code) }))} empty={t("anyCategory")} />
        <TextField form={form} name="offerId" label={t("offerId")} optional nullable />
      </FormGrid>
      <FormGrid>
        <TextField form={form} name="userBps" label={t("userBps")} type="number" hint={t("bpsHint")} />
        <TextField form={form} name="reserveBps" label={t("reserveBps")} type="number" hint={t("reserveHint")} />
      </FormGrid>
      <FormGrid className="lg:grid-cols-3">
        <TextField form={form} name="fixedUser" label={t("fixedUser")} optional nullable />
        <TextField form={form} name="minUser" label={t("minUser")} optional nullable />
        <TextField form={form} name="maxUser" label={t("maxUser")} optional nullable />
      </FormGrid>
      <FormGrid>
        <DateTimeField form={form} name="startsAt" label={t("startsAt")} optional nullable />
        <DateTimeField form={form} name="endsAt" label={t("endsAt")} optional nullable />
      </FormGrid>
      <CheckField form={form} name="active" label={t("activeField")} />
      <AreaField form={form} name="reason" label={t("reason")} rows={2} />
    </>
  );
}

/* --- Campagnes promotionnelles (CDC 8.1, 19) ------------------------------- */

export function CampaignsScreen() {
  const t = useTranslations("admin.finance.campaigns");
  const locale = useLocale();
  const session = useSession();
  const { data, error, loading, reload } = useApi<Campaigns>("/admin/finance/campaigns");
  const canEdit = session.can("growth.manage");
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={canEdit ? <CampaignDialog /> : null}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<Megaphone />} title={t("empty")} />}
        columns={[
          {
            key: "name",
            header: t("campaign"),
            cell: (row) => (
              <span className="flex flex-col">
                <span className="font-medium text-ink">{locale === "fr" ? row.nameFr : row.nameEn}</span>
                <Mono className="text-xs">{row.code}</Mono>
              </span>
            ),
          },
          { key: "bonus", header: t("bonus"), cell: (row) => <span className="text-[13px] text-ink-2">{[row.bonusBps ? `+${bps(row.bonusBps, locale)}` : null, BigInt(row.bonusMicros) > 0n ? `+${microsToInput(row.bonusMicros)} $` : null].filter(Boolean).join(" · ") || "—"}</span> },
          {
            key: "budget",
            header: t("budget"),
            cell: (row) => {
              const budget = BigInt(row.budgetMicros);
              const spent = BigInt(row.spentMicros);
              const ratio = budget > 0n ? Number((spent * 1000n) / budget) / 10 : 0;
              return (
                <span className="flex min-w-40 flex-col gap-1">
                  <span className="tabular text-[13px] text-ink-2">
                    <Money micros={row.spentMicros} /> / <Money micros={row.budgetMicros} />
                  </span>
                  <span className="h-1.5 w-full rounded-full bg-sunken" aria-hidden="true">
                    <span className={cn("block h-full rounded-full", ratio >= 90 ? "bg-warn" : "bg-accent")} style={{ width: `${Math.min(100, ratio)}%` }} />
                  </span>
                </span>
              );
            },
          },
          { key: "period", header: t("period"), cell: (row) => <span className="text-[13px] text-ink-2">{date(row.startsAt, locale, "day")} – {date(row.endsAt, locale, "day")}</span> },
          { key: "active", header: t("state"), cell: (row) => (row.active ? <Badge tone="success">{t("active")}</Badge> : <Badge>{t("inactive")}</Badge>) },
          { key: "edit", header: <span className="sr-only">{t("edit")}</span>, align: "right", cell: (row) => (canEdit ? <CampaignDialog campaign={row} /> : null) },
        ]}
      />
    </FinanceFrame>
  );
}

type CampaignForm = UseFormReturn<z.input<typeof campaignSchema>, unknown, z.output<typeof campaignSchema>>;

function CampaignDialog({ campaign }: { campaign?: Campaigns[number] }) {
  const t = useTranslations("admin.finance.campaigns");
  return (
    <FormDialog
      wide
      trigger={
        campaign ? (
          <Button size="sm" variant="ghost">
            {t("edit")}
          </Button>
        ) : (
          <Button>
            <Plus />
            {t("create")}
          </Button>
        )
      }
      title={campaign ? t("editTitle") : t("create")}
      description={t("dialogHint")}
      schema={campaignSchema}
      defaults={{
        code: campaign?.code ?? "",
        nameFr: campaign?.nameFr ?? "",
        nameEn: campaign?.nameEn ?? "",
        bonusBps: campaign?.bonusBps ?? 0,
        bonus: campaign ? microsToInput(campaign.bonusMicros) : "0",
        categories: (campaign?.categories ?? []) as (typeof CATEGORY_CODES)[number][],
        partnerIds: campaign?.partnerIds ?? [],
        countries: campaign?.countries ?? [],
        budget: campaign ? microsToInput(campaign.budgetMicros) : "",
        startsAt: campaign?.startsAt ?? "",
        endsAt: campaign?.endsAt ?? "",
        active: campaign?.active ?? false,
      }}
      onSubmit={(values) => api(campaign ? `/admin/finance/campaigns/${campaign.id}` : "/admin/finance/campaigns", { method: campaign ? "PUT" : "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/finance/campaigns"
    >
      {(form) => <CampaignFields form={form} />}
    </FormDialog>
  );
}

function CampaignFields({ form }: { form: CampaignForm }) {
  const t = useTranslations("admin.finance.campaigns");
  const tCategory = useTranslations("categories");
  const partners = usePartnerOptions();
  return (
    <>
      <FormGrid className="lg:grid-cols-3">
        <TextField form={form} name="code" label={t("code")} hint={t("codeHint")} />
        <TextField form={form} name="nameFr" label={t("nameFr")} />
        <TextField form={form} name="nameEn" label={t("nameEn")} />
        <TextField form={form} name="bonusBps" label={t("bonusBps")} type="number" hint={t("bonusBpsHint")} />
        <TextField form={form} name="bonus" label={t("bonusUsd")} hint={t("bonusUsdHint")} />
        <TextField form={form} name="budget" label={t("budgetUsd")} />
        <DateTimeField form={form} name="startsAt" label={t("startsAt")} />
        <DateTimeField form={form} name="endsAt" label={t("endsAt")} />
      </FormGrid>
      <ListField form={form} name="countries" label={t("countries")} hint={t("countriesHint")} optional />
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">{t("categories")}</legend>
        <div className="grid gap-x-6 sm:grid-cols-3">
          {CATEGORY_CODES.map((code) => (
            <label key={code} className="flex items-center gap-2.5 border-b border-line py-2 text-sm text-ink">
              <input type="checkbox" value={code} className="size-4 accent-[var(--accent)]" {...form.register("categories")} />
              {tCategory(code)}
            </label>
          ))}
        </div>
      </fieldset>
      {partners.length ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink">{t("partners")}</legend>
          <div className="grid gap-x-6 sm:grid-cols-3">
            {partners.map((partner) => (
              <label key={partner.value} className="flex items-center gap-2.5 border-b border-line py-2 text-sm text-ink">
                <input type="checkbox" value={partner.value} className="size-4 accent-[var(--accent)]" {...form.register("partnerIds")} />
                {partner.label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <CheckField form={form} name="active" label={t("activeField")} hint={t("activeHint")} />
    </>
  );
}

/* --- Moyens de retrait (CDC 10.3) ------------------------------------------ */

export function ChannelsScreen() {
  const t = useTranslations("admin.finance.channels");
  const locale = useLocale();
  const session = useSession();
  const { data, error, loading, reload } = useApi<Channels>("/admin/finance/channels");
  const canEdit = session.can("settings.financial");
  return (
    <FinanceFrame title={t("title")} description={t("description")} actions={canEdit ? <ChannelCreateDialog /> : null}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.code}
        empty={<Empty icon={<Landmark />} title={t("empty")} />}
        columns={[
          {
            key: "name",
            header: t("channel"),
            cell: (row) => (
              <span className="flex flex-col">
                <span className="font-medium text-ink">{locale === "fr" ? row.nameFr : row.nameEn}</span>
                <Mono className="text-xs">
                  {row.code} · {row.currency}
                  {row.network ? ` · ${row.network}` : ""}
                </Mono>
              </span>
            ),
          },
          { key: "mode", header: t("mode"), cell: (row) => <span className="text-[13px] text-ink-2">{row.mode === "MANUAL" ? t("manual") : t("automatic")} · {row.provider}</span> },
          { key: "countries", header: t("countries"), cell: (row) => <span className="text-[13px] text-ink-2">{row.countries.join(", ") || "—"}</span> },
          { key: "limits", header: t("limits"), cell: (row) => <span className="tabular text-[13px] text-ink-2"><Money micros={row.minMicros} /> – <Money micros={row.maxMicros} /></span> },
          { key: "fees", header: t("fees"), cell: (row) => <span className="tabular text-[13px] text-ink-2"><Money micros={row.feeFixedMicros} /> + {bps(row.feeBps, locale)}</span> },
          {
            key: "confirmed",
            header: t("operational"),
            cell: (row) =>
              row.operationalConfirmedAt ? (
                <span className="inline-flex items-center gap-1.5 text-[13px] text-ink-2">
                  <CircleCheck className="size-3.5 text-gain" aria-hidden="true" />
                  {date(row.operationalConfirmedAt, locale, "day")}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
                  <CircleDashed className="size-3.5" aria-hidden="true" />
                  {t("unconfirmed")}
                </span>
              ),
          },
          { key: "enabled", header: t("state"), cell: (row) => (row.enabled ? <Badge tone="success">{t("enabled")}</Badge> : <Badge>{t("disabled")}</Badge>) },
          { key: "edit", header: <span className="sr-only">{t("edit")}</span>, align: "right", cell: (row) => (canEdit ? <ChannelDialog channel={row} /> : null) },
        ]}
      />
    </FinanceFrame>
  );
}

function ChannelCreateDialog() {
  const t = useTranslations("admin.finance.channels");
  return (
    <FormDialog
      wide
      trigger={
        <Button>
          <Plus />
          {t("create")}
        </Button>
      }
      title={t("create")}
      description={t("createHint")}
      schema={payoutChannelCreateSchema}
      defaults={{ code: "", destinationType: "PHONE_MVOLA", currency: "", network: "", nameFr: "", nameEn: "", provider: "manual", countries: [] }}
      onSubmit={(values) => api("/admin/finance/channels", { method: "POST", body: values })}
      submitLabel={t("save")}
      success={t("created")}
      refresh="/admin/finance/channels"
    >
      {(form) => (
        <>
          <FormGrid className="lg:grid-cols-3">
            <TextField form={form} name="code" label={t("code")} hint={t("codeHint")} />
            <SelectField form={form} name="destinationType" label={t("destinationType")} options={DESTINATION_TYPES.map((value) => ({ value, label: value }))} />
            <TextField form={form} name="provider" label={t("provider")} />
            <TextField form={form} name="currency" label={t("currency")} hint={t("currencyHint")} />
            <TextField form={form} name="network" label={t("network")} optional />
          </FormGrid>
          <FormGrid>
            <TextField form={form} name="nameFr" label={t("nameFr")} />
            <TextField form={form} name="nameEn" label={t("nameEn")} />
          </FormGrid>
          <ListField form={form} name="countries" label={t("countries")} hint={t("countriesHint")} />
        </>
      )}
    </FormDialog>
  );
}

/**
 * Réglages d'un moyen de retrait. La confirmation opérationnelle atteste
 * qu'un virement réel a abouti : sans elle, le moyen ne peut pas être ouvert
 * aux membres (CDC 10.3).
 */
function ChannelDialog({ channel }: { channel: ChannelRow }) {
  const t = useTranslations("admin.finance.channels");
  return (
    <FormDialog
      wide
      trigger={
        <Button size="sm" variant="ghost">
          {t("edit")}
        </Button>
      }
      title={t("editTitle", { code: channel.code })}
      description={t("editHint")}
      schema={payoutChannelSchema}
      defaults={{
        nameFr: channel.nameFr,
        nameEn: channel.nameEn,
        provider: channel.provider,
        mode: channel.mode,
        countries: channel.countries,
        min: microsToInput(channel.minMicros),
        max: microsToInput(channel.maxMicros),
        dailyMax: microsToInput(channel.dailyMaxMicros),
        monthlyMax: microsToInput(channel.monthlyMaxMicros),
        feeFixed: microsToInput(channel.feeFixedMicros),
        feeBps: channel.feeBps,
        fxMarginBps: channel.fxMarginBps,
        etaHours: channel.etaHours,
        requiredLevel: channel.requiredLevel,
        enabled: channel.enabled,
        operationalConfirmed: Boolean(channel.operationalConfirmedAt),
        noteFr: channel.noteFr ?? "",
        noteEn: channel.noteEn ?? "",
        reason: "",
      }}
      onSubmit={(values) => api(`/admin/finance/channels/${channel.code}`, { method: "PUT", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/finance/channels"
    >
      {(form) => (
        <>
          <FormGrid className="lg:grid-cols-3">
            <TextField form={form} name="nameFr" label={t("nameFr")} />
            <TextField form={form} name="nameEn" label={t("nameEn")} />
            <TextField form={form} name="provider" label={t("provider")} />
            <SelectField
              form={form}
              name="mode"
              label={t("mode")}
              options={[
                { value: "AUTOMATIC", label: t("automatic") },
                { value: "MANUAL", label: t("manual") },
              ]}
            />
            <TextField form={form} name="etaHours" label={t("etaHours")} type="number" />
            <TextField form={form} name="requiredLevel" label={t("requiredLevel")} type="number" hint={t("requiredLevelHint")} />
            <TextField form={form} name="min" label={t("min")} />
            <TextField form={form} name="max" label={t("max")} />
            <TextField form={form} name="feeFixed" label={t("feeFixed")} />
            <TextField form={form} name="dailyMax" label={t("dailyMax")} />
            <TextField form={form} name="monthlyMax" label={t("monthlyMax")} />
            <TextField form={form} name="feeBps" label={t("feeBps")} type="number" />
            <TextField form={form} name="fxMarginBps" label={t("fxMarginBps")} type="number" />
          </FormGrid>
          <ListField form={form} name="countries" label={t("countries")} hint={t("countriesHint")} />
          <FormGrid>
            <AreaField form={form} name="noteFr" label={t("noteFr")} optional rows={2} />
            <AreaField form={form} name="noteEn" label={t("noteEn")} optional rows={2} />
          </FormGrid>
          <CheckField form={form} name="operationalConfirmed" label={t("operationalField")} hint={t("operationalHint")} />
          <CheckField form={form} name="enabled" label={t("enabledField")} hint={t("enabledHint")} />
          <AreaField form={form} name="reason" label={t("reason")} rows={2} />
        </>
      )}
    </FormDialog>
  );
}

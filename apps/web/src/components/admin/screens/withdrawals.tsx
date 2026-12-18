"use client";

import { Badge, Button, Notice, toast } from "@taskora/ui";
import { manualPaymentSchema, withdrawalReviewSchema } from "@taskora/validation";
import { Banknote, Check, Eye, FileText, HandCoins, Send, ShieldAlert, TriangleAlert, Users2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import { ConfirmAction } from "@/components/app/confirm";
import { Uploads, type UploadedFile } from "@/components/member/uploads";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { Block, Details, Metric, Metrics, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { countryLabel, number } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction } from "../form-dialog";
import { AreaField, BackLink, ChoiceFilter, Filters, FormGrid, Mono, Person, Row, Rows, SearchFilter, SelectField, TextField, When, useAdminHref, useList, useStatusOptions } from "../kit";
import type { Channels, Revealed, WithdrawalFile, WithdrawalRow } from "../types";

const STATUSES = ["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING", "PAID", "FAILED", "REJECTED", "CANCELLED"] as const;
const PAYMENTS = ["CREATED", "SENT", "UNKNOWN", "SUCCEEDED", "FAILED"] as const;

/** Montant versé dans la devise du moyen de retrait (Ariary, USDT…), tel que l'API le renvoie. */
function Payout({ amount, currency }: { amount: string; currency: string }) {
  const locale = useLocale();
  return (
    <span className="tabular whitespace-nowrap">
      {number(amount, locale, 6)} {currency}
    </span>
  );
}

export function WithdrawalsScreen() {
  const t = useTranslations("admin.withdrawals");
  const locale = useLocale();
  const router = useRouter();
  const to = useAdminHref();
  const session = useSession();
  const list = useList<WithdrawalRow>("/admin/withdrawals", ["q", "status", "channel", "payment"]);
  const channels = useApi<Channels>(session.can("finance.read") ? "/admin/finance/channels" : null);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <SearchFilter label={t("search")} />
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("withdrawal", STATUSES)} />
        <ChoiceFilter label={t("payment")} name="payment" options={useStatusOptions("payment", PAYMENTS)} />
        {channels.data ? <ChoiceFilter label={t("channel")} name="channel" options={channels.data.map((channel) => ({ value: channel.code, label: locale === "fr" ? channel.nameFr : channel.nameEn }))} /> : null}
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/withdrawals/${row.id}`))}
        pagination={list.pagination}
        empty={<Empty icon={<Banknote />} title={t("empty")} />}
        columns={[
          { key: "ref", header: t("reference"), cell: (row) => <Mono>{row.reference}</Mono> },
          { key: "user", header: t("member"), cell: (row) => <Person user={row.user} /> },
          {
            key: "channel",
            header: t("channel"),
            cell: (row) => (
              <span className="flex flex-col">
                <span className="text-[13px]">{locale === "fr" ? row.channel.nameFr : row.channel.nameEn}</span>
                <span className="text-xs text-muted">{row.channel.mode === "MANUAL" ? t("manual") : t("automatic")}</span>
              </span>
            ),
          },
          {
            key: "status",
            header: t("status"),
            cell: (row) => (
              <span className="flex flex-col items-start gap-1">
                <Status kind="withdrawal" value={row.status} />
                {row.reviewReasons.length ? <span className="text-xs text-warn">{row.reviewReasons.join(", ")}</span> : null}
              </span>
            ),
          },
          { key: "risk", header: t("risk"), cell: (row) => <Status kind="risk" value={row.riskLevel} /> },
          { key: "amount", header: t("amount"), align: "right", cell: (row) => <Money micros={row.amountMicros} /> },
          { key: "payout", header: t("payout"), align: "right", cell: (row) => <Payout amount={row.payoutAmount} currency={row.payoutCurrency} /> },
          { key: "date", header: t("requested"), cell: (row) => <When value={row.createdAt} relativeTime /> },
        ]}
      />
    </>
  );
}

/* --- Dossier d'un retrait (CDC 10.4 à 10.6) -------------------------------- */

export function WithdrawalScreen({ id }: { id: string }) {
  const t = useTranslations("admin.withdrawals");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const session = useSession();
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const { attempt } = useAdminAction();
  const { data, error, reload } = useApi<WithdrawalFile>(`/admin/withdrawals/${id}`);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;

  const refresh = ["/admin/withdrawals", "/admin/queues"];
  const open = data.payments.find((payment) => payment.status === "CREATED" || payment.status === "SENT" || payment.status === "UNKNOWN");
  const unknown = data.payments.some((payment) => payment.status === "UNKNOWN");
  const reviewable = data.status === "REQUESTED" || data.status === "IN_REVIEW";
  const payable = data.status === "APPROVED";
  const own = data.user.id === session.userId;
  const approvedByMe = Boolean(data.approvedBy && data.approvedBy === session.userId);
  const channelName = locale === "fr" ? data.channel.nameFr : data.channel.nameEn;

  return (
    <>
      <PageHeader
        back={<BackLink href="/withdrawals">{t("title")}</BackLink>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xl">{data.reference}</span>
            <Status kind="withdrawal" value={data.status} />
          </span>
        }
        description={t("summary", { channel: channelName, date: new Date(data.createdAt).toLocaleString(locale) })}
        actions={
          own ? null : (
            <>
              {session.can("withdrawals.pay") ? (
                <ConfirmAction
                  trigger={
                    <Button size="sm" variant="secondary">
                      <Eye />
                      {t("reveal")}
                    </Button>
                  }
                  title={t("revealTitle")}
                  description={t("revealBody")}
                  confirmLabel={t("reveal")}
                  onConfirm={() =>
                    attempt(async () => {
                      setRevealed(await api<Revealed>(`/admin/withdrawals/${data.id}/reveal`, { method: "POST" }));
                    })
                  }
                />
              ) : null}
              {reviewable && session.can("withdrawals.review") ? (
                <>
                  <ReviewDialog file={data} decision="REJECT" />
                  <ReviewDialog file={data} decision="APPROVE" />
                </>
              ) : null}
              {payable && session.can("withdrawals.pay") && data.channel.mode === "AUTOMATIC" ? (
                <ConfirmAction
                  trigger={
                    <Button size="sm">
                      <Send />
                      {t("send")}
                    </Button>
                  }
                  title={t("sendTitle")}
                  description={t("sendBody", { provider: data.channel.provider })}
                  confirmLabel={t("send")}
                  onConfirm={() =>
                    attempt(async () => {
                      // L'issue est dite telle quelle : un envoi sans réponse claire reste « à confirmer », jamais « payé ».
                      const { status } = await api<{ status: string }>(`/admin/withdrawals/${data.id}/send`, { method: "POST" });
                      if (status === "SUCCEEDED" || status === "SENT") toast.success(t("sent"));
                      else if (status === "UNKNOWN") toast.error(t("sentUnknown"));
                      else if (status === "FAILED") toast.error(t("sentFailed"));
                      else toast.message(t("sentSkipped"));
                    }, { refresh })
                  }
                />
              ) : null}
              {(payable || open) && session.can("withdrawals.pay") ? <ManualDialog file={data} unknown={unknown} /> : null}
            </>
          )
        }
      />

      <div className="mb-8 flex flex-col gap-3 empty:hidden">
        {own ? <Notice tone="warning" title={t("ownTitle")}>{t("ownBody")}</Notice> : null}
        {unknown ? (
          <Notice tone="danger" icon={<TriangleAlert />} title={t("unknownTitle")}>
            {t("unknownBody")}
          </Notice>
        ) : null}
        {payable && approvedByMe ? (
          <Notice tone="info" icon={<Users2 />} title={t("secondTitle")}>
            {t("secondBody")}
          </Notice>
        ) : null}
        {data.reviewReasons.length && reviewable ? (
          <Notice tone="warning" icon={<ShieldAlert />} title={t("reviewTitle")}>
            {data.reviewReasons.join(" · ")}
          </Notice>
        ) : null}
        {data.rejectionReason ? <Notice tone="warning" title={t("rejectionReason")}>{data.rejectionReason}</Notice> : null}
        {revealed ? (
          <Notice tone="info" icon={<Eye />} title={t("revealedTitle")}>
            <span className="block font-mono text-[13px] text-ink">{revealed.destination}</span>
            <span className="block">{revealed.holderName}</span>
            <span className="mt-1 block text-xs text-muted">{t("revealedTrace")}</span>
          </Notice>
        ) : null}
      </div>

      <div className="flex flex-col gap-12">
        <Metrics>
          <Metric label={t("amount")} value={<Money micros={data.amountMicros} />} />
          <Metric label={t("fee")} value={<Money micros={data.feeMicros} />} />
          <Metric label={t("net")} value={<Money micros={data.netMicros} />} />
          <Metric label={t("payout")} value={<Payout amount={data.payoutAmount} currency={data.payoutCurrency} />} hint={t("rate", { rate: data.rateApplied })} />
          <Metric label={t("risk")} value={<Status kind="risk" value={data.riskLevel} />} />
        </Metrics>

        <div className="grid gap-12 lg:grid-cols-2">
          <Block title={t("beneficiary")}>
            <Details
              rows={[
                { label: t("member"), value: <Person user={data.user} /> },
                { label: t("memberStatus"), value: <Status kind="user" value={data.user.status} /> },
                { label: t("country"), value: countryLabel(data.user.country, locale) },
                { label: t("memberSince"), value: <When value={data.user.createdAt} style="day" /> },
                { label: t("holder"), value: data.holderName },
                { label: t("destination"), value: <Mono>{data.destinationMask}</Mono> },
                { label: t("methodAdded"), value: <When value={data.method.createdAt} style="long" /> },
                { label: t("methodVerified"), value: <When value={data.method.verifiedAt} style="long" /> },
                { label: t("methodUsable"), value: <When value={data.method.usableFrom} style="long" /> },
              ]}
            />
          </Block>
          <Block title={t("processing")}>
            <Details
              rows={[
                { label: t("channel"), value: <>{channelName} <span className="text-muted">· {data.channel.mode === "MANUAL" ? t("manual") : t("automatic")} · {data.channel.provider}</span></> },
                { label: t("approvedAt"), value: data.approvedAt ? <>{new Date(data.approvedAt).toLocaleString(locale)}{approvedByMe ? <span className="text-muted"> · {t("byYou")}</span> : null}</> : "—" },
                { label: t("paidAt"), value: <When value={data.paidAt} style="long" /> },
                { label: t("closedAt"), value: <When value={data.closedAt} style="long" /> },
                { label: t("exchangeRate"), value: data.exchangeRate ? <>{data.exchangeRate.base}/{data.exchangeRate.quote} {data.exchangeRate.rate} <span className="text-muted">· {data.exchangeRate.manual ? t("manualRate") : data.exchangeRate.source}</span></> : "—" },
                { label: t("clientKey"), value: <Mono className="break-all text-xs">{data.clientKey}</Mono> },
              ]}
            />
          </Block>
        </div>

        <Block title={t("payments")} description={t("paymentsHint")}>
          <DataTable
            rows={data.payments}
            rowKey={(row) => row.id}
            empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noPayments")}</p>}
            columns={[
              { key: "attempt", header: "#", cell: (row) => <span className="tabular">{row.attempt}</span> },
              { key: "provider", header: t("provider"), cell: (row) => <Mono>{row.provider}</Mono> },
              { key: "status", header: tCommon("status"), cell: (row) => <Status kind="payment" value={row.status} /> },
              { key: "amount", header: tCommon("amount"), align: "right", cell: (row) => <Payout amount={row.amount} currency={row.currency} /> },
              { key: "ref", header: t("providerRef"), cell: (row) => (row.providerRef ? <Mono>{row.providerRef}</Mono> : "—") },
              { key: "cost", header: t("cost"), align: "right", cell: (row) => <Money micros={row.costMicros} /> },
              {
                key: "detail",
                header: t("detail"),
                cell: (row) => (
                  <span className="flex flex-col gap-0.5 text-[13px]">
                    {row.errorMessage ? <span className="text-danger">{row.errorMessage}</span> : null}
                    {row.proofFileId ? (
                      <a href={`/api/v1/files/${row.proofFileId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
                        <FileText className="size-3.5" aria-hidden="true" />
                        {t("proof")}
                      </a>
                    ) : null}
                    {row.checkedAt ? <span className="text-xs text-muted">{t("checked", { date: new Date(row.checkedAt).toLocaleString(locale) })}</span> : null}
                  </span>
                ),
              },
              { key: "date", header: tCommon("date"), cell: (row) => <When value={row.createdAt} /> },
            ]}
          />
        </Block>

        <Block title={t("history")}>
          <Rows>
            {data.events.map((event) => (
              <Row
                key={event.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {event.fromStatus ? <Status kind="withdrawal" value={event.fromStatus} /> : null}
                    {event.fromStatus ? <span className="text-muted">/</span> : null}
                    <Status kind="withdrawal" value={event.toStatus} />
                  </span>
                }
                meta={event.note ?? undefined}
              >
                <When value={event.createdAt} />
              </Row>
            ))}
          </Rows>
        </Block>

        <div className="grid gap-12 lg:grid-cols-3">
          <Block title={t("sources")} description={t("sourcesHint")}>
            {data.sources.length ? (
              <Rows>
                {data.sources.map((source) => (
                  <Row key={source.partner} title={source.partner} meta={t("conversions", { count: source.count })}>
                    <Money micros={source.total} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
          <Block title={t("previous")}>
            {data.previous.length ? (
              <Rows>
                {data.previous.map((row) => (
                  <Row key={row.status} title={<Status kind="withdrawal" value={row.status} />} meta={t("count", { count: row.count })}>
                    <Money micros={row.totalMicros} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("firstWithdrawal")}</p>
            )}
          </Block>
          <Block title={t("alerts")}>
            {data.alerts.length ? (
              <Rows>
                {data.alerts.map((alert) => (
                  <Row key={alert.id} title={<Mono>{alert.type}</Mono>} meta={<Status kind="risk" value={alert.level} />}>
                    <Status kind="fraud" value={alert.status} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
        </div>
      </div>
    </>
  );
}

/**
 * Décision de l'équipe. Un rejet rembourse le solde du membre et lui montre
 * le motif ; une approbation au-delà du seuil de double validation attend
 * qu'une seconde personne paie (CDC 10.4).
 */
function ReviewDialog({ file, decision }: { file: WithdrawalFile; decision: "APPROVE" | "REJECT" }) {
  const t = useTranslations("admin.withdrawals");
  const approve = decision === "APPROVE";
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant={approve ? "primary" : "danger-outline"}>
          {approve ? <Check /> : <X />}
          {approve ? t("approve") : t("reject")}
        </Button>
      }
      title={approve ? t("approveTitle") : t("rejectTitle")}
      description={approve ? t("approveHint") : t("rejectHint")}
      schema={withdrawalReviewSchema}
      defaults={{ decision, reason: "" }}
      onSubmit={(values) => api(`/admin/withdrawals/${file.id}/review`, { method: "POST", body: values })}
      submitLabel={approve ? t("approve") : t("reject")}
      danger={!approve}
      success={approve ? t("approved") : t("rejected")}
      refresh={["/admin/withdrawals", "/admin/queues"]}
    >
      {(form) => <AreaField form={form} name="reason" label={approve ? t("noteOptional") : t("reasonShown")} optional={approve} rows={3} />}
    </FormDialog>
  );
}

/**
 * Preuve d'un virement manuel : déposée avant le constat, rattachée au
 * paiement par son identifiant. Elle reste dans le dossier, lisible par
 * l'équipe seule (CDC 10.5).
 */
function ProofField({ form }: { form: UseFormReturn<z.input<typeof manualPaymentSchema>, unknown, z.output<typeof manualPaymentSchema>> }) {
  const t = useTranslations("admin.withdrawals");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  return (
    <Uploads
      purpose="payment"
      max={1}
      files={files}
      label={t("proofUpload")}
      hint={t("proofUploadHint")}
      onChange={(next) => {
        setFiles(next);
        form.setValue("proofFileId", next[0]?.id, { shouldDirty: true });
      }}
    />
  );
}

/**
 * Règlement constaté à la main : virement fait hors de la plateforme, ou
 * issue d'un paiement inconnu vérifiée chez le prestataire. Une réussite exige
 * la référence du virement ; elle ne peut servir qu'une fois (CDC 10.5, 10.6).
 */
function ManualDialog({ file, unknown }: { file: WithdrawalFile; unknown: boolean }) {
  const t = useTranslations("admin.withdrawals");
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant={unknown || file.channel.mode === "MANUAL" ? "primary" : "secondary"}>
          <HandCoins />
          {unknown ? t("settleUnknown") : t("manualPay")}
        </Button>
      }
      title={unknown ? t("settleUnknown") : t("manualPay")}
      description={t("manualHint")}
      schema={manualPaymentSchema}
      defaults={{ outcome: "SUCCEEDED", providerRef: "", cost: "0", note: "" }}
      onSubmit={(values) => api(`/admin/withdrawals/${file.id}/manual`, { method: "POST", body: values })}
      submitLabel={t("record")}
      success={t("recorded")}
      refresh={["/admin/withdrawals", "/admin/queues"]}
    >
      {(form) => (
        <>
          <SelectField
            form={form}
            name="outcome"
            label={t("outcome")}
            options={[
              { value: "SUCCEEDED", label: t("outcomes.SUCCEEDED") },
              { value: "FAILED", label: t("outcomes.FAILED") },
            ]}
          />
          <FormGrid>
            <TextField form={form} name="providerRef" label={t("providerRef")} hint={t("providerRefHint")} />
            <TextField form={form} name="cost" label={t("costUsd")} hint={t("costHint")} />
          </FormGrid>
          <AreaField form={form} name="note" label={t("note")} optional rows={3} />
          <ProofField form={form} />
          <p className="text-[13px] text-muted">
            <Badge className="mr-2">{t("trace")}</Badge>
            {t("traceHint")}
          </p>
        </>
      )}
    </FormDialog>
  );
}

"use client";

import { Badge, Button, InfoTip } from "@taskora/ui";
import { conversionDecisionSchema } from "@taskora/validation";
import { ArrowLeftRight, Gavel, Radio, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { Block, Details, Metric, Metrics, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { countryLabel, date } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction } from "../form-dialog";
import { AdminLink, AreaField, BackLink, ChoiceFilter, Code, Filters, Mono, Person, Row, Rows, SearchFilter, SelectField, When, YesNo, useAdminHref, useList, useStatusOptions } from "../kit";
import type { ConversionFile, ConversionRow, WebhookFile, WebhookRow } from "../types";
import { usePartnerOptions } from "./offers";

/* --- Conversions (CDC 7.3, 8) --------------------------------------------- */

export function ConversionsScreen() {
  const t = useTranslations("admin.conversions");
  const router = useRouter();
  const to = useAdminHref();
  const list = useList<ConversionRow>("/admin/conversions", ["q", "status", "partnerId", "review"]);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <SearchFilter label={t("search")} />
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("conversion", ["PENDING", "APPROVED", "REJECTED", "REVERSED"])} />
        <ChoiceFilter label={t("partner")} name="partnerId" options={usePartnerOptions()} />
        <ChoiceFilter label={t("review")} name="review" options={[{ value: "true", label: t("inReview") }]} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/conversions/${row.id}`))}
        pagination={list.pagination}
        empty={<Empty icon={<ArrowLeftRight />} title={t("empty")} />}
        columns={[
          { key: "ref", header: t("reference"), cell: (row) => <Mono>{row.reference}</Mono> },
          { key: "user", header: t("member"), cell: (row) => <Person user={row.user} /> },
          {
            key: "offer",
            header: t("mission"),
            cell: (row) => (
              <span className="flex max-w-xs flex-col">
                <span className="truncate">{row.offerTitle}</span>
                <span className="text-xs text-muted">
                  {row.partner.name}
                  {row.goalName ? ` · ${row.goalName}` : ""}
                </span>
              </span>
            ),
          },
          {
            key: "status",
            header: t("status"),
            cell: (row) => (
              <span className="flex flex-wrap items-center gap-1.5">
                <Status kind="conversion" value={row.status} />
                {row.reward ? <Status kind="reward" value={row.reward.status} /> : null}
                {row.contested ? <Badge tone="warning">{t("contested")}</Badge> : null}
              </span>
            ),
          },
          { key: "flags", header: t("flags"), cell: (row) => (row.flags.length ? <span className="text-[13px] text-warn">{row.flags.join(", ")}</span> : <span className="text-muted">—</span>) },
          { key: "gross", header: t("gross"), align: "right", cell: (row) => <Money micros={row.grossMicros} /> },
          { key: "user", header: t("userShare"), align: "right", cell: (row) => (row.reward ? <Money micros={row.reward.userMicros} /> : "—") },
          { key: "date", header: t("occurred"), cell: (row) => <When value={row.occurredAt} /> },
        ]}
      />
    </>
  );
}

export function ConversionScreen({ id }: { id: string }) {
  const t = useTranslations("admin.conversions");
  const tCommon = useTranslations("common");
  const tLedger = useTranslations("ledger");
  const locale = useLocale();
  const session = useSession();
  const { data, error, reload } = useApi<ConversionFile>(`/admin/conversions/${id}`);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;
  const reward = data.reward;
  return (
    <>
      <PageHeader
        back={<BackLink href="/conversions">{t("title")}</BackLink>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xl">{data.reference}</span>
            <Status kind="conversion" value={data.status} />
            {reward ? <Status kind="reward" value={reward.status} /> : null}
          </span>
        }
        description={data.offerTitle}
        actions={session.can("conversions.manage") ? <DecisionDialog file={data} /> : null}
      />
      {data.click?.vpn ? (
        <p className="animate-fade mb-8 flex items-center gap-1.5">
          <Badge tone="warning">{t("vpnTitle")}</Badge>
          <InfoTip label={t("vpnTitle")}>{t("vpnBody")}</InfoTip>
        </p>
      ) : null}
      <div className="flex flex-col gap-12">
        {reward ? (
          <Metrics>
            <Metric label={t("gross")} value={<Money micros={reward.grossMicros} />} />
            <Metric label={t("userShare")} value={<Money micros={reward.userMicros} />} />
            <Metric label={t("bonus")} value={<Money micros={reward.bonusMicros} />} />
            <Metric label={t("commission")} value={<Money micros={reward.commissionMicros} />} tone="gain" />
            <Metric label={t("reserve")} value={<Money micros={reward.reserveMicros} />} hint={t("availableAt", { date: date(reward.availableAt, locale, "day") })} />
          </Metrics>
        ) : null}
        <div className="grid gap-12 lg:grid-cols-2">
          <Block title={t("facts")}>
            <Details
              rows={[
                { label: t("member"), value: <Person user={data.user} /> },
                { label: t("partner"), value: <AdminLink href={`/partners/${data.partner.id}`}>{data.partner.name}</AdminLink> },
                { label: t("type"), value: data.type },
                { label: t("externalId"), value: <Mono>{data.externalId}</Mono> },
                { label: t("goal"), value: data.goalName ?? data.goalId ?? "—" },
                { label: t("country"), value: countryLabel(data.country, locale) },
                { label: t("flags"), value: data.flags.length ? data.flags.join(", ") : "—" },
                { label: t("contested"), value: <YesNo value={data.contested} /> },
                { label: t("occurred"), value: <When value={data.occurredAt} style="long" /> },
                { label: t("validated"), value: <When value={data.validatedAt} style="long" /> },
                { label: t("reversed"), value: <When value={data.reversedAt} style="long" /> },
              ]}
            />
          </Block>
          <Block title={t("click")} description={t("clickHint")}>
            {data.click ? (
              <Details
                rows={[
                  { label: t("clickedAt"), value: <When value={data.click.createdAt} style="long" /> },
                  { label: t("clickCountry"), value: countryLabel(data.click.country, locale) },
                  { label: t("vpn"), value: <YesNo value={data.click.vpn} /> },
                  { label: t("ipHash"), value: data.click.ipHash ? <Mono className="break-all">{data.click.ipHash.slice(0, 16)}</Mono> : "—" },
                  { label: t("deviceHash"), value: data.click.deviceHash ? <Mono className="break-all">{data.click.deviceHash.slice(0, 16)}</Mono> : "—" },
                  { label: t("userAgent"), value: <span className="text-[13px] text-ink-2">{data.click.userAgent ?? "—"}</span> },
                  { label: t("tracking"), value: <Mono>{data.click.trackingRef}</Mono> },
                ]}
              />
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("noClick")}</p>
            )}
          </Block>
        </div>

        <Block title={t("events")}>
          {data.events.length ? (
            <Rows>
              {data.events.map((event) => (
                <Row
                  key={event.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      <Mono>{event.kind}</Mono>
                      {event.fromStatus || event.toStatus ? (
                        <span className="text-[13px] text-muted">
                          {event.fromStatus ?? "—"} / {event.toStatus ?? "—"}
                        </span>
                      ) : null}
                    </span>
                  }
                  meta={event.details ? <span className="font-mono text-xs">{JSON.stringify(event.details).slice(0, 220)}</span> : undefined}
                >
                  <When value={event.createdAt} />
                </Row>
              ))}
            </Rows>
          ) : (
            <p className="border-y border-line py-5 text-sm text-muted">{t("noEvents")}</p>
          )}
        </Block>

        {reward?.reversals.length ? (
          <Block title={t("reversals")}>
            <DataTable
              rows={reward.reversals}
              rowKey={(row) => row.id}
              columns={[
                { key: "source", header: t("source"), cell: (row) => <Mono>{row.source}</Mono> },
                { key: "reason", header: tCommon("reason"), cell: (row) => row.reason },
                { key: "amount", header: tCommon("amount"), align: "right", cell: (row) => <Money micros={row.amountMicros} /> },
                { key: "negative", header: t("leftNegative"), align: "right", cell: (row) => <Money micros={row.leftNegativeMicros} /> },
                { key: "date", header: tCommon("date"), cell: (row) => <When value={row.createdAt} /> },
              ]}
            />
          </Block>
        ) : null}

        <Block title={t("ledger")} description={t("ledgerHint")}>
          {data.operations.length ? (
            <Rows>
              {data.operations.map((operation) => (
                <li key={operation.id} className="border-b border-line py-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <span className="text-sm text-ink">
                      {tLedger.has(operation.type as Parameters<typeof tLedger>[0]) ? tLedger(operation.type as Parameters<typeof tLedger>[0]) : operation.type}
                      <Mono className="ml-2 text-xs">{operation.reference}</Mono>
                    </span>
                    <When value={operation.createdAt} />
                  </div>
                  <ul className="mt-2 grid gap-1 text-[13px]">
                    {operation.entries.map((entry) => (
                      <li key={entry.id} className="flex justify-between gap-4">
                        <Mono className="text-xs">{entry.account.code}</Mono>
                        <span className="tabular">
                          {entry.direction === "DEBIT" ? t("debit") : t("credit")} <Money micros={entry.amountMicros} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </Rows>
          ) : (
            <p className="border-y border-line py-5 text-sm text-muted">{t("noLedger")}</p>
          )}
        </Block>

        <div className="grid gap-12 lg:grid-cols-3">
          <Block title={t("webhooks")}>
            {data.webhooks.length ? (
              <Rows>
                {data.webhooks.map((hook) => (
                  <Row key={hook.id} title={<AdminLink href={`/webhooks/${hook.id}`}>{date(hook.receivedAt, locale)}</AdminLink>} meta={hook.lastError ?? (hook.signatureValid ? t("signatureOk") : t("signatureBad"))}>
                    <Status kind="webhook" value={hook.status} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
          <Block title={t("alerts")}>
            {data.alerts.length ? (
              <Rows>
                {data.alerts.map((alert) => (
                  <Row key={alert.id} title={<Mono>{alert.type}</Mono>} meta={t("score", { score: alert.score })}>
                    <Status kind="fraud" value={alert.status} />
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="border-y border-line py-5 text-sm text-muted">{t("none")}</p>
            )}
          </Block>
          <Block title={t("disputes")}>
            {data.disputes.length ? (
              <Rows>
                {data.disputes.map((dispute) => (
                  <Row key={dispute.id} title={<AdminLink href={`/disputes?status=${dispute.status}`}>{dispute.subject}</AdminLink>} meta={dispute.reference}>
                    <Status kind="dispute" value={dispute.status} />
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
 * Décision sur une conversion, toujours motivée et journalisée : une annulation
 * reprend la récompense au membre, une mise en attente la gèle (CDC 8).
 */
function DecisionDialog({ file }: { file: ConversionFile }) {
  const t = useTranslations("admin.conversions");
  const options = (["APPROVE", "REJECT", "REVERSE", "HOLD"] as const).map((value) => ({ value, label: t(`decisions.${value}`) }));
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <Gavel />
          {t("decide")}
        </Button>
      }
      title={t("decide")}
      description={t("decideHint")}
      schema={conversionDecisionSchema}
      defaults={{ decision: file.status === "APPROVED" ? "REVERSE" : "APPROVE", reason: "" }}
      onSubmit={(values) => api(`/admin/conversions/${file.id}/decision`, { method: "POST", body: values })}
      submitLabel={t("apply")}
      success={t("decided")}
      refresh={["/admin/conversions", "/admin/queues"]}
    >
      {(form) => (
        <>
          <SelectField form={form} name="decision" label={t("decision")} options={options} />
          <AreaField form={form} name="reason" label={t("reason")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Notifications reçues (CDC 7.3, 31) ----------------------------------- */

export function WebhooksScreen() {
  const t = useTranslations("admin.webhooks");
  const router = useRouter();
  const to = useAdminHref();
  const list = useList<WebhookRow>("/admin/webhooks", ["status", "source"]);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("webhook", ["RECEIVED", "PROCESSING", "PROCESSED", "IGNORED", "REJECTED", "FAILED"])} />
        <ChoiceFilter label={t("source")} name="source" options={(["PARTNER", "PAYMENT", "KYC"] as const).map((value) => ({ value, label: t(`sources.${value}`) }))} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/webhooks/${row.id}`))}
        pagination={list.pagination}
        empty={<Empty icon={<Radio />} title={t("empty")} />}
        columns={[
          { key: "date", header: t("received"), cell: (row) => <When value={row.receivedAt} /> },
          { key: "source", header: t("source"), cell: (row) => t(`sources.${row.source as "PARTNER" | "PAYMENT" | "KYC"}`) },
          { key: "status", header: t("status"), cell: (row) => <Status kind="webhook" value={row.status} /> },
          { key: "signature", header: t("signature"), cell: (row) => (row.signatureValid ? <span className="text-[13px] text-ink-2">{t("valid")}</span> : <span className="text-[13px] text-danger">{t("invalid")}</span>) },
          { key: "attempts", header: t("attempts"), align: "right", cell: (row) => <span className="tabular">{row.attempts}</span> },
          { key: "duplicates", header: t("duplicates"), align: "right", cell: (row) => <span className="tabular">{row.duplicates}</span> },
          { key: "error", header: t("error"), cell: (row) => <span className="line-clamp-1 max-w-xs text-[13px] text-danger">{row.lastError ?? ""}</span> },
        ]}
      />
    </>
  );
}

export function WebhookScreen({ id }: { id: string }) {
  const t = useTranslations("admin.webhooks");
  const session = useSession();
  const { attempt } = useAdminAction();
  const { data, error, reload } = useApi<WebhookFile>(`/admin/webhooks/${id}`);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;
  return (
    <>
      <PageHeader
        back={<BackLink href="/webhooks">{t("title")}</BackLink>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {t(`sources.${data.source as "PARTNER" | "PAYMENT" | "KYC"}`)}
            <Status kind="webhook" value={data.status} />
          </span>
        }
        description={<Mono>{data.id}</Mono>}
        actions={
          session.can("system.manage") && data.signatureValid && data.status !== "PROCESSED" ? (
            <ConfirmAction
              trigger={
                <Button size="sm" variant="secondary">
                  <RotateCcw />
                  {t("replay")}
                </Button>
              }
              title={t("replayTitle")}
              description={t("replayBody")}
              confirmLabel={t("replay")}
              onConfirm={() => attempt(() => api(`/admin/webhooks/${data.id}/replay`, { method: "POST" }), { success: t("replayed"), refresh: "/admin/webhooks" })}
            />
          ) : null
        }
      />
      <div className="flex flex-col gap-12">
        <Details
          rows={[
            { label: t("partner"), value: data.partner && data.partnerId ? <AdminLink href={`/partners/${data.partnerId}`}>{data.partner.name}</AdminLink> : "—" },
            { label: t("conversion"), value: data.conversionId ? <AdminLink href={`/conversions/${data.conversionId}`}>{t("openConversion")}</AdminLink> : "—" },
            { label: t("received"), value: <When value={data.receivedAt} style="long" /> },
            { label: t("processed"), value: <When value={data.processedAt} style="long" /> },
            { label: t("signature"), value: data.signatureValid ? t("valid") : <span className="text-danger">{t("invalid")}</span> },
            { label: t("attempts"), value: <span className="tabular">{data.attempts}</span> },
            { label: t("nextAttempt"), value: <When value={data.nextAttemptAt} style="long" /> },
            { label: t("duplicates"), value: <span className="tabular">{data.duplicates}</span> },
            { label: t("dedupe"), value: <Mono className="break-all">{data.dedupeKey}</Mono> },
            { label: t("origin"), value: <Mono>{[data.method, data.ip].filter(Boolean).join(" · ")}</Mono> },
            { label: t("url"), value: <Mono className="break-all">{data.url}</Mono> },
            { label: t("error"), value: data.lastError ? <span className="text-danger">{data.lastError}</span> : "—" },
          ]}
        />
        <Block title={t("tries")}>
          <DataTable
            rows={data.tries}
            rowKey={(row) => row.id}
            empty={<p className="border-y border-line py-5 text-sm text-muted">{t("noTries")}</p>}
            columns={[
              { key: "attempt", header: "#", cell: (row) => <span className="tabular">{row.attempt}</span> },
              { key: "ok", header: t("status"), cell: (row) => (row.ok ? <Badge tone="success">{t("ok")}</Badge> : <Badge tone="danger">{t("failed")}</Badge>) },
              { key: "duration", header: t("duration"), align: "right", cell: (row) => <span className="tabular">{row.durationMs} ms</span> },
              { key: "error", header: t("error"), cell: (row) => <span className="text-[13px] text-danger">{row.error ?? ""}</span> },
              { key: "date", header: t("received"), cell: (row) => <When value={row.createdAt} /> },
            ]}
          />
        </Block>
        <div className="grid gap-12 lg:grid-cols-2">
          <Block title={t("headers")}>
            <Code value={data.headers} />
          </Block>
          <Block title={t("body")}>
            <Code value={data.body ?? ""} />
          </Block>
        </div>
      </div>
    </>
  );
}

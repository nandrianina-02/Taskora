"use client";

import { Button, Dialog, DialogContent, DialogTrigger, InfoTip } from "@taskora/ui";
import { blockedEntitySchema, fraudDecisionSchema } from "@taskora/validation";
import { Ban, CircleCheck, Gavel, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty, Status } from "@/components/app/data";
import { PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction } from "../form-dialog";
import { AdminLink, AreaField, ChoiceFilter, Code, DateTimeField, Filters, FormGrid, Mono, Person, SelectField, SubNav, TextField, When, useList, useStatusOptions } from "../kit";
import type { Blocks, FraudRow } from "../types";

function FraudFrame({ title, description, actions, children }: { title: string; description: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const t = useTranslations("admin.fraud.tabs");
  return (
    <>
      <PageHeader title={title} description={description} actions={actions} />
      <SubNav
        items={[
          { href: "/fraud", label: t("alerts"), exact: true },
          { href: "/fraud/blocks", label: t("blocks") },
        ]}
      />
      {children}
    </>
  );
}

/** Libellé d'un signal ; un type inconnu de l'interface reste lisible tel quel. */
function useSignalLabel() {
  const t = useTranslations("admin.fraud.signals");
  return (type: string) => {
    const key = type as Parameters<typeof t>[0];
    return t.has(key) ? t(key) : type;
  };
}

/* --- Alertes (CDC 12.2) ---------------------------------------------------- */

export function FraudScreen() {
  const t = useTranslations("admin.fraud");
  const session = useSession();
  const signal = useSignalLabel();
  const list = useList<FraudRow>("/admin/fraud", ["status", "level"]);
  const statusOptions = useStatusOptions("fraud", ["OPEN", "REVIEWING", "CONFIRMED", "DISMISSED"]);
  const levelOptions = useStatusOptions("risk", ["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
  const canDecide = session.can("fraud.manage");
  return (
    <FraudFrame
      title={t("title")}
      description={
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {t("description")}
          {/* Un signal oriente la revue, il ne condamne pas : un VPN ou un appareil partagé ont souvent une explication honnête (CDC 12.1). */}
          <InfoTip label={t("noticeTitle")}>
            <span className="font-medium text-ink">{t("noticeTitle")}.</span> {t("noticeBody")}
          </InfoTip>
        </span>
      }
    >
      <Filters>
        <ChoiceFilter label={t("status")} name="status" options={statusOptions} />
        <ChoiceFilter label={t("level")} name="level" options={levelOptions} />
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        pagination={list.pagination}
        empty={<Empty icon={<CircleCheck />} title={t("empty")} />}
        columns={[
          {
            key: "signal",
            header: t("signal"),
            cell: (row) => (
              <span className="flex flex-col">
                <span className="text-ink">{signal(row.type)}</span>
                <Mono className="text-xs">{row.type}</Mono>
              </span>
            ),
          },
          { key: "user", header: t("member"), cell: (row) => <Person user={row.user} /> },
          { key: "level", header: t("level"), cell: (row) => <Status kind="risk" value={row.level} /> },
          { key: "score", header: t("score"), align: "right", cell: (row) => <span className="tabular">{row.score}</span> },
          {
            key: "link",
            header: t("subject"),
            cell: (row) =>
              row.conversionId ? (
                <AdminLink href={`/conversions/${row.conversionId}`} className="text-[13px]">
                  {t("conversion")}
                </AdminLink>
              ) : row.withdrawalId ? (
                <AdminLink href={`/withdrawals/${row.withdrawalId}`} className="text-[13px]">
                  {t("withdrawal")}
                </AdminLink>
              ) : (
                <span className="text-[13px] text-muted">{t("account")}</span>
              ),
          },
          {
            key: "status",
            header: t("status"),
            cell: (row) => (
              <span className="flex max-w-xs flex-col gap-0.5">
                <Status kind="fraud" value={row.status} />
                {row.resolution ? <span className="line-clamp-2 text-xs text-muted">{row.resolution}</span> : null}
              </span>
            ),
          },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
          { key: "decide", header: <span className="sr-only">{t("decide")}</span>, align: "right", cell: (row) => <DecisionDialog alert={row} canDecide={canDecide} /> },
        ]}
      />
    </FraudFrame>
  );
}

/**
 * Examen d'une alerte : les détails bruts restent lisibles par tous, la
 * décision est réservée à fraud.manage. Clore exige un motif, conservé au
 * journal (CDC 12.2, 16.7).
 */
function DecisionDialog({ alert, canDecide }: { alert: FraudRow; canDecide: boolean }) {
  const t = useTranslations("admin.fraud");
  const signal = useSignalLabel();
  const closed = alert.status === "CONFIRMED" || alert.status === "DISMISSED";
  const statuses = useStatusOptions("fraud", closed ? [] : alert.status === "REVIEWING" ? ["CONFIRMED", "DISMISSED"] : ["REVIEWING", "CONFIRMED", "DISMISSED"]);
  const tCommon = useTranslations("common");
  if (closed || !canDecide) {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button size="sm" variant="ghost">
            {t("view")}
          </Button>
        </DialogTrigger>
        <DialogContent title={signal(alert.type)} description={t("detailsHint")} closeLabel={tCommon("close")}>
          <Code value={alert.details} />
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <FormDialog
      wide
      trigger={
        <Button size="sm" variant="secondary">
          <Gavel />
          {t("decide")}
        </Button>
      }
      title={signal(alert.type)}
      description={t("decideHint")}
      schema={fraudDecisionSchema}
      defaults={{ status: statuses[0]?.value as "REVIEWING" | "CONFIRMED" | "DISMISSED", resolution: "" }}
      onSubmit={(values) => api(`/admin/fraud/${alert.id}/decision`, { method: "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh={["/admin/fraud", "/admin/queues"]}
    >
      {(form) => (
        <>
          <Code value={alert.details} />
          <SelectField form={form} name="status" label={t("decision")} options={statuses} />
          <AreaField form={form} name="resolution" label={t("resolution")} hint={t("resolutionHint")} optional rows={3} />
        </>
      )}
    </FormDialog>
  );
}

/* --- Blocages (CDC 12.4) --------------------------------------------------- */

const BLOCK_TYPES = ["IP", "EMAIL_DOMAIN", "EMAIL", "DEVICE", "DESTINATION", "COUNTRY"] as const;

export function BlocksScreen() {
  const t = useTranslations("admin.fraud.blocks");
  const tType = useTranslations("admin.fraud.blockTypes");
  const session = useSession();
  const { attempt } = useAdminAction();
  const { data, error, loading, reload } = useApi<Blocks>("/admin/fraud/blocks");
  const canManage = session.can("fraud.manage");
  return (
    <FraudFrame title={t("title")} description={t("description")} actions={canManage ? <BlockDialog /> : null}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.id}
        empty={<Empty icon={<Ban />} title={t("empty")} />}
        columns={[
          { key: "type", header: t("type"), cell: (row) => <span className="text-[13px] text-ink-2">{BLOCK_TYPES.includes(row.type as (typeof BLOCK_TYPES)[number]) ? tType(row.type as (typeof BLOCK_TYPES)[number]) : row.type}</span> },
          { key: "value", header: t("value"), cell: (row) => <Mono className="break-all">{row.value}</Mono> },
          { key: "reason", header: t("reason"), cell: (row) => <span className="line-clamp-2 max-w-sm text-[13px] text-ink-2">{row.reason}</span> },
          { key: "expires", header: t("expires"), cell: (row) => (row.expiresAt ? <When value={row.expiresAt} /> : <span className="text-[13px] text-muted">{t("never")}</span>) },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
          {
            key: "remove",
            header: <span className="sr-only">{t("remove")}</span>,
            align: "right",
            cell: (row) =>
              canManage ? (
                <ConfirmAction
                  trigger={
                    <Button size="sm" variant="ghost">
                      <Trash2 />
                      {t("remove")}
                    </Button>
                  }
                  title={t("removeTitle")}
                  description={t("removeHint", { value: row.value })}
                  confirmLabel={t("remove")}
                  danger
                  onConfirm={() => attempt(() => api(`/admin/fraud/blocks/${row.id}`, { method: "DELETE" }), { success: t("removed"), refresh: "/admin/fraud/blocks" })}
                />
              ) : null,
          },
        ]}
      />
    </FraudFrame>
  );
}

function BlockDialog() {
  const t = useTranslations("admin.fraud.blocks");
  const tType = useTranslations("admin.fraud.blockTypes");
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus />
          {t("create")}
        </Button>
      }
      title={t("create")}
      description={t("createHint")}
      schema={blockedEntitySchema}
      defaults={{ type: "EMAIL_DOMAIN", value: "", reason: "", expiresAt: undefined }}
      onSubmit={(values) => api("/admin/fraud/blocks", { method: "POST", body: values })}
      submitLabel={t("save")}
      success={t("saved")}
      refresh="/admin/fraud/blocks"
    >
      {(form) => (
        <>
          <FormGrid>
            <SelectField form={form} name="type" label={t("type")} options={BLOCK_TYPES.map((value) => ({ value, label: tType(value) }))} />
            <TextField form={form} name="value" label={t("value")} hint={t("valueHint")} />
          </FormGrid>
          <DateTimeField form={form} name="expiresAt" label={t("expires")} hint={t("expiresHint")} optional />
          <AreaField form={form} name="reason" label={t("reason")} rows={3} />
        </>
      )}
    </FormDialog>
  );
}

"use client";

import { Button, Field, Input, Select } from "@taskora/ui";
import { reportQuery } from "@taskora/validation";
import { Archive, Download, FileSpreadsheet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DataTable, Empty } from "@/components/app/data";
import { Block, PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { useNow } from "@/lib/client";
import { number } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { FormGrid, Mono, When } from "../kit";
import { useAdminAction } from "../form-dialog";
import type { Reports } from "../types";

const KINDS = ["finance", "partners", "missions", "users", "withdrawals", "ledger"] as const;
const FORMATS = ["csv", "xlsx", "pdf"] as const;

/** Mois courant au format de la saisie « month », vide tant que l'heure du navigateur n'est pas connue. */
function monthOf(now: number): string {
  if (!now) return "";
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Rapports à la demande (CDC 24) : téléchargés tout de suite, ou archivés pour
 * être retrouvés plus tard tels qu'ils étaient au moment de leur création.
 */
export function ReportsScreen() {
  const t = useTranslations("admin.reports");
  const locale = useLocale();
  const now = useNow();
  const { attempt, pending } = useAdminAction();
  const { data, error, loading, reload } = useApi<Reports>("/admin/reports");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("finance");
  const [format, setFormat] = useState<(typeof FORMATS)[number]>("csv");
  const [mode, setMode] = useState<"month" | "range">("month");
  const [month, setMonth] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const period = mode === "month" ? month || monthOf(now) : from && to ? `${from}_${to}` : "";
  const parsed = reportQuery.safeParse({ kind, period, format });
  const query = parsed.success ? new URLSearchParams({ kind: parsed.data.kind, period: parsed.data.period, format: parsed.data.format }).toString() : null;

  const kindLabel = (value: string) => ((KINDS as readonly string[]).includes(value) ? t(`kinds.${value as (typeof KINDS)[number]}`) : value);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-col gap-14">
        <Block title={t("generate")} description={t("generateHint")} className="animate-rise">
          <div className="flex flex-col gap-5 border-t border-line pt-5">
            <FormGrid className="lg:grid-cols-3">
              <Field label={t("kind")}>
                {(props) => (
                  <Select {...props} value={kind} onChange={(event) => setKind(event.target.value as (typeof KINDS)[number])}>
                    {KINDS.map((value) => (
                      <option key={value} value={value}>
                        {kindLabel(value)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t("periodMode")}>
                {(props) => (
                  <Select {...props} value={mode} onChange={(event) => setMode(event.target.value === "range" ? "range" : "month")}>
                    <option value="month">{t("month")}</option>
                    <option value="range">{t("range")}</option>
                  </Select>
                )}
              </Field>
              <Field label={t("format")}>
                {(props) => (
                  <Select {...props} value={format} onChange={(event) => setFormat(event.target.value as (typeof FORMATS)[number])}>
                    {FORMATS.map((value) => (
                      <option key={value} value={value}>
                        {t(`formats.${value}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </FormGrid>
            {mode === "month" ? (
              <FormGrid className="lg:grid-cols-3">
                <Field label={t("month")}>{(props) => <Input {...props} type="month" value={month || monthOf(now)} onChange={(event) => setMonth(event.target.value)} />}</Field>
              </FormGrid>
            ) : (
              <FormGrid className="lg:grid-cols-3">
                <Field label={t("from")}>{(props) => <Input {...props} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />}</Field>
                <Field label={t("to")}>{(props) => <Input {...props} type="date" value={to} onChange={(event) => setTo(event.target.value)} />}</Field>
              </FormGrid>
            )}
            <div className="flex flex-wrap gap-2">
              {query ? (
                <Button asChild>
                  <a href={`/api/v1/admin/reports/download?${query}`} download>
                    <Download />
                    {t("download")}
                  </a>
                </Button>
              ) : (
                <Button disabled>
                  <Download />
                  {t("download")}
                </Button>
              )}
              <Button
                variant="secondary"
                pending={pending}
                disabled={!parsed.success}
                onClick={() => {
                  if (parsed.success) void attempt(() => api("/admin/reports", { method: "POST", body: parsed.data }), { success: t("archived"), refresh: "/admin/reports" });
                }}
              >
                <Archive />
                {t("archive")}
              </Button>
            </div>
          </div>
        </Block>

        <Block title={t("archives")} description={t("archivesHint")}>
          <DataTable
            rows={data}
            loading={loading}
            error={error}
            onRetry={reload}
            rowKey={(row) => row.id}
            empty={<Empty icon={<FileSpreadsheet />} title={t("empty")} />}
            columns={[
              { key: "kind", header: t("kind"), cell: (row) => <span className="text-ink">{kindLabel(row.kind)}</span> },
              { key: "period", header: t("period"), cell: (row) => <Mono>{row.period.replace("_", " – ")}</Mono> },
              { key: "format", header: t("format"), cell: (row) => <span className="text-[13px] uppercase text-ink-2">{row.format}</span> },
              { key: "size", header: t("size"), align: "right", cell: (row) => <span className="tabular text-[13px] text-ink-2">{t("kilobytes", { size: number(row.size / 1024, locale, 1) })}</span> },
              { key: "date", header: t("createdAt"), cell: (row) => <When value={row.createdAt} /> },
              {
                key: "get",
                header: <span className="sr-only">{t("download")}</span>,
                align: "right",
                cell: (row) => (
                  <Button asChild size="sm" variant="ghost">
                    <a href={`/api/v1/admin/reports/${row.id}`} download>
                      <Download />
                      {t("download")}
                    </a>
                  </Button>
                ),
              },
            ]}
          />
        </Block>
      </div>
    </>
  );
}

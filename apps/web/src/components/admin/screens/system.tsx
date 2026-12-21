"use client";

import { Badge, Button, Dialog, DialogContent, DialogTrigger, Switch, cn, toast } from "@taskora/ui";
import { Activity, Play, ScrollText, Timer, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ConfirmAction } from "@/components/app/confirm";
import { DataTable, Empty } from "@/components/app/data";
import { PageHeader } from "@/components/app/page";
import { api } from "@/lib/api";
import { useNow } from "@/lib/client";
import { number } from "@/lib/format";
import { invalidate, useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";
import { useSession } from "@/lib/session";
import { useAdminAction } from "../form-dialog";
import { AdminLink, Code, Filters, Mono, SearchFilter, SubNav, When, useList } from "../kit";
import type { AccessRow, AuditRow, Jobs } from "../types";

function SystemFrame({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const t = useTranslations("admin.system.tabs");
  const session = useSession();
  return (
    <>
      <PageHeader title={title} description={description} />
      <SubNav
        items={[
          { href: "/system", label: t("audit"), exact: true, hidden: !session.can("audit.read") },
          { href: "/system/access", label: t("access"), hidden: !session.can("audit.read") },
          { href: "/system/jobs", label: t("jobs"), hidden: !session.can("system.manage") },
        ]}
      />
      {children}
    </>
  );
}

/** Filtre sur l'auteur, posé depuis un lien : un identifiant ne se tape pas à la main. */
function ActorFilter({ base }: { base: string }) {
  const t = useTranslations("admin.system");
  const { get } = useSearch();
  const actorId = get("actorId");
  if (!actorId) return null;
  return (
    <p className="mb-4 flex items-center gap-2 text-[13px] text-ink-2">
      {t("actorFilter")} <Mono className="text-xs">{actorId}</Mono>
      <AdminLink href={base} className="inline-flex items-center gap-1 text-accent">
        <X className="size-3.5" aria-hidden="true" />
        {t("clear")}
      </AdminLink>
    </p>
  );
}

function Actor({ id, email, base }: { id: string | null; email: string | null; base: string }) {
  const t = useTranslations("admin.system");
  if (!id) return <span className="text-[13px] text-muted">{t("systemActor")}</span>;
  return (
    <AdminLink href={`${base}?actorId=${id}`} className="text-[13px]">
      {email ?? id}
    </AdminLink>
  );
}

/* --- Journal des actions (CDC 16.7) ---------------------------------------- */

export function AuditScreen() {
  const t = useTranslations("admin.system.audit");
  const list = useList<AuditRow>("/admin/system/audit", ["entity", "entityId", "actorId", "action"], 30);
  return (
    <SystemFrame title={t("title")} description={t("description")}>
      <Filters>
        <SearchFilter label={t("action")} name="action" />
        <SearchFilter label={t("entity")} name="entity" />
        <SearchFilter label={t("entityId")} name="entityId" />
      </Filters>
      <ActorFilter base="/system" />
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        pagination={list.pagination}
        empty={<Empty icon={<ScrollText />} title={t("empty")} />}
        columns={[
          {
            key: "action",
            header: t("action"),
            cell: (row) => (
              <span className="flex flex-col">
                <Mono className="text-ink">{row.action}</Mono>
                <span className="text-xs text-muted">
                  {row.entity}
                  {row.entityId ? ` · ${row.entityId}` : ""}
                </span>
              </span>
            ),
          },
          { key: "actor", header: t("actor"), cell: (row) => <Actor id={row.actorId} email={row.actor} base="/system" /> },
          { key: "reason", header: t("reason"), cell: (row) => <span className="line-clamp-2 max-w-sm text-[13px] text-ink-2">{row.reason ?? "—"}</span> },
          { key: "ip", header: t("ip"), cell: (row) => <Mono className="text-xs">{row.ip ?? "—"}</Mono> },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
          { key: "diff", header: <span className="sr-only">{t("details")}</span>, align: "right", cell: (row) => (row.before !== null || row.after !== null ? <ChangeDialog row={row} /> : null) },
        ]}
      />
    </SystemFrame>
  );
}

function ChangeDialog({ row }: { row: AuditRow }) {
  const t = useTranslations("admin.system.audit");
  const tCommon = useTranslations("common");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          {t("details")}
        </Button>
      </DialogTrigger>
      <DialogContent wide title={row.action} description={row.requestId ? t("request", { id: row.requestId }) : undefined} closeLabel={tCommon("close")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink">{t("before")}</span>
            <Code value={row.before} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink">{t("after")}</span>
            <Code value={row.after} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* --- Journal des accès de l'équipe (CDC 16.7) ------------------------------ */

export function AccessScreen() {
  const t = useTranslations("admin.system.access");
  const list = useList<AccessRow>("/admin/system/access", ["actorId"], 30);
  return (
    <SystemFrame title={t("title")} description={t("description")}>
      <ActorFilter base="/system/access" />
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        pagination={list.pagination}
        empty={<Empty icon={<Activity />} title={t("empty")} />}
        columns={[
          {
            key: "request",
            header: t("request"),
            cell: (row) => (
              <span className="flex max-w-md items-baseline gap-2">
                <Mono className="w-14 shrink-0 text-xs font-medium text-ink">{row.method}</Mono>
                <Mono className="truncate text-xs">{row.path}</Mono>
              </span>
            ),
          },
          { key: "status", header: t("status"), align: "right", cell: (row) => <span className={cn("tabular text-[13px]", row.status >= 500 ? "text-danger" : row.status >= 400 ? "text-warn" : "text-ink-2")}>{row.status}</span> },
          { key: "duration", header: t("duration"), align: "right", cell: (row) => <span className="tabular text-[13px] text-ink-2">{t("ms", { value: row.durationMs })}</span> },
          { key: "actor", header: t("actor"), cell: (row) => <Actor id={row.actorId} email={row.actor} base="/system/access" /> },
          { key: "ip", header: t("ip"), cell: (row) => <Mono className="text-xs">{row.ip ?? "—"}</Mono> },
          { key: "date", header: t("date"), cell: (row) => <When value={row.createdAt} /> },
        ]}
      />
    </SystemFrame>
  );
}

/* --- Tâches programmées (CDC 22) ------------------------------------------- */

/**
 * Chaque tâche peut tourner plusieurs fois sans doublon : la relancer à la
 * main est sans risque. Une tâche coupée ne tourne plus seule ; la lancer
 * quand même demande une confirmation explicite.
 */
export function JobsScreen() {
  const t = useTranslations("admin.system.jobs");
  const locale = useLocale();
  const now = useNow();
  const { attempt } = useAdminAction();
  const { data, error, loading, reload } = useApi<Jobs>("/admin/system/jobs");
  const run = (name: string, force: boolean) =>
    attempt(async () => {
      const { result } = await api<{ result: unknown }>(`/admin/system/jobs/${name}/run`, { method: "POST", body: { force } });
      const is = (key: string) => typeof result === "object" && result !== null && key in result;
      if (is("queued")) toast.info(t("queued"));
      else if (is("skipped")) toast.info(t("skipped"));
      else toast.success(t("done"));
      invalidate("/admin/system/jobs");
    });
  const toggle = (name: string, enabled: boolean) => attempt(() => api(`/admin/system/jobs/${name}`, { method: "PUT", body: { enabled } }), { success: enabled ? t("enabledDone") : t("disabledDone"), refresh: "/admin/system/jobs" });
  return (
    <SystemFrame title={t("title")} description={t("description")}>
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        onRetry={reload}
        rowKey={(row) => row.name}
        empty={<Empty icon={<Timer />} title={t("empty")} />}
        columns={[
          {
            key: "name",
            header: t("job"),
            cell: (row) => (
              <span className="flex max-w-md flex-col">
                <span className="text-ink">{locale === "fr" ? row.descriptionFr : row.descriptionEn}</span>
                <Mono className="text-xs">
                  {row.name} · {row.queue}
                </Mono>
              </span>
            ),
          },
          { key: "cron", header: t("cron"), cell: (row) => <Mono className="text-xs">{row.cron}</Mono> },
          {
            key: "last",
            header: t("lastRun"),
            cell: (row) => {
              const state = row.state;
              const running = Boolean(now && state?.lockedUntil && new Date(state.lockedUntil).getTime() > now);
              return (
                <span className="flex max-w-xs flex-col gap-1">
                  <span className="flex items-center gap-2">
                    {running ? <Badge tone="info">{t("running")}</Badge> : state?.lastStatus === "OK" ? <Badge tone="success">{t("ok")}</Badge> : state?.lastStatus === "ERROR" ? <Badge tone="danger">{t("error")}</Badge> : <Badge>{t("never")}</Badge>}
                    {state?.lastRunAt ? <When value={state.lastRunAt} /> : null}
                  </span>
                  {state?.lastDurationMs !== null && state?.lastDurationMs !== undefined ? <span className="text-xs text-muted">{state.lastDurationMs < 1000 ? t("durationMs", { value: state.lastDurationMs }) : t("duration", { value: number(state.lastDurationMs / 1000, locale, 1) })}</span> : null}
                  {state?.lastError ? <span className="line-clamp-2 text-xs text-danger">{state.lastError}</span> : null}
                </span>
              );
            },
          },
          {
            key: "enabled",
            header: t("enabled"),
            cell: (row) => <Switch aria-label={t("enabled")} checked={row.state?.enabled ?? true} onCheckedChange={(checked) => void toggle(row.name, checked)} />,
          },
          {
            key: "actions",
            header: <span className="sr-only">{t("actions")}</span>,
            align: "right",
            cell: (row) => {
              const disabled = row.state?.enabled === false;
              return (
                <span className="flex justify-end gap-1">
                  {row.state?.lastResult !== null && row.state?.lastResult !== undefined ? <ResultDialog name={row.name} result={row.state.lastResult} /> : null}
                  <ConfirmAction
                    trigger={
                      <Button size="sm" variant="secondary">
                        <Play />
                        {t("run")}
                      </Button>
                    }
                    title={t("runTitle", { name: row.name })}
                    description={disabled ? t("runDisabledHint") : t("runHint")}
                    confirmLabel={t("run")}
                    onConfirm={() => run(row.name, disabled)}
                  />
                </span>
              );
            },
          },
        ]}
      />
    </SystemFrame>
  );
}

function ResultDialog({ name, result }: { name: string; result: unknown }) {
  const t = useTranslations("admin.system.jobs");
  const tCommon = useTranslations("common");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          {t("result")}
        </Button>
      </DialogTrigger>
      <DialogContent title={t("resultTitle", { name })} closeLabel={tCommon("close")}>
        <Code value={result} />
      </DialogContent>
    </Dialog>
  );
}

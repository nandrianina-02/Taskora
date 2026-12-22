"use client";

import { Badge, Button, Checkbox, Notice, Select, Textarea, cn, stagger } from "@taskora/ui";
import { TICKET_CATEGORIES } from "@taskora/shared";
import { adminReplySchema, disputeDecisionSchema } from "@taskora/validation";
import { ArrowUpRight, CheckCheck, FileText, Gavel, LifeBuoy, Mail, Reply, Send, UserCheck, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DataTable, Empty, ErrorState, Money, Pagination, RowsSkeleton, Status } from "@/components/app/data";
import { Block, Details, PageHeader } from "@/components/app/page";
import { Uploads, type UploadedFile } from "@/components/member/uploads";
import { api } from "@/lib/api";
import { countryLabel, date } from "@/lib/format";
import { useZodForm } from "@/lib/forms";
import { useApi } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { FormDialog, useAdminAction, useSubmit } from "../form-dialog";
import { AdminLink, AreaField, BackLink, ChoiceFilter, Filters, Mono, Person, SearchFilter, SelectField, TextField, When, useAdminHref, useList, useStatusOptions } from "../kit";
import type { ContactRow, DisputeRow, TicketFile, TicketRow } from "../types";

const TICKET_STATUSES = ["OPEN", "WAITING_USER", "WAITING_AGENT", "RESOLVED", "CLOSED"] as const;
const PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

function useCategoryLabels() {
  const t = useTranslations("ticketCategories");
  return (code: string) => (t.has(code as Parameters<typeof t>[0]) ? t(code as Parameters<typeof t>[0]) : code);
}

/* --- Demandes d'assistance (CDC 15) ---------------------------------------- */

export function TicketsScreen() {
  const t = useTranslations("admin.support");
  const router = useRouter();
  const to = useAdminHref();
  const session = useSession();
  const category = useCategoryLabels();
  const list = useList<TicketRow>("/admin/tickets", ["q", "status", "category", "agentId"]);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <SearchFilter label={t("search")} />
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("ticket", TICKET_STATUSES)} />
        <ChoiceFilter label={t("category")} name="category" options={TICKET_CATEGORIES.map((code) => ({ value: code, label: category(code) }))} />
        {session.userId ? <ChoiceFilter label={t("assignee")} name="agentId" options={[{ value: session.userId, label: t("mine") }]} /> : null}
      </Filters>
      <DataTable
        rows={list.rows}
        loading={list.loading}
        error={list.error}
        onRetry={list.reload}
        className={list.stale ? "opacity-50 transition-opacity" : undefined}
        rowKey={(row) => row.id}
        onRowClick={(row) => router.push(to(`/support/${row.id}`))}
        pagination={list.pagination}
        empty={<Empty icon={<LifeBuoy />} title={t("empty")} />}
        columns={[
          {
            key: "subject",
            header: t("subject"),
            cell: (row) => (
              <span className="flex max-w-sm flex-col">
                <span className="flex items-center gap-1.5 truncate font-medium text-ink">
                  {row.escalatedAt ? <ArrowUpRight className="size-3.5 shrink-0 text-danger" aria-label={t("escalated")} /> : null}
                  <span className="truncate">{row.subject}</span>
                </span>
                <span className="font-mono text-xs text-muted">{row.reference}</span>
              </span>
            ),
          },
          { key: "user", header: t("member"), cell: (row) => <Person user={row.user} /> },
          { key: "category", header: t("category"), cell: (row) => <span className="text-[13px] text-ink-2">{category(row.category)}</span> },
          { key: "priority", header: t("priority"), cell: (row) => <Status kind="priority" value={row.priority} /> },
          { key: "status", header: t("status"), cell: (row) => <Status kind="ticket" value={row.status} /> },
          { key: "agent", header: t("assignee"), cell: (row) => <span className="text-[13px] text-ink-2">{row.agent?.profile?.firstName ?? (row.agent ? t("assigned") : "—")}</span> },
          { key: "last", header: t("lastMessage"), cell: (row) => <When value={row.lastMessageAt} relativeTime /> },
        ]}
      />
    </>
  );
}

export function TicketScreen({ id }: { id: string }) {
  const t = useTranslations("admin.support");
  const locale = useLocale();
  const session = useSession();
  const category = useCategoryLabels();
  const statusOptions = useStatusOptions("ticket", TICKET_STATUSES);
  const priorityOptions = useStatusOptions("priority", PRIORITIES);
  const { attempt } = useAdminAction();
  const { data, error, reload } = useApi<TicketFile>(`/admin/tickets/${id}`);
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <RowsSkeleton rows={8} />;
  const canReply = session.can("support.reply");
  const refresh = ["/admin/tickets", "/admin/queues"];
  const patch = (body: Record<string, unknown>, success: string) => attempt(() => api(`/admin/tickets/${data.id}`, { method: "PATCH", body }), { success, refresh });
  const mine = data.agentId === session.userId;
  return (
    <>
      <PageHeader
        back={<BackLink href="/support">{t("title")}</BackLink>}
        title={data.subject}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Mono>{data.reference}</Mono>
            <Status kind="ticket" value={data.status} />
            <Status kind="priority" value={data.priority} />
            {data.escalatedAt ? <Badge tone="danger">{t("escalated")}</Badge> : null}
          </span>
        }
      />
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-8">
          <ol className="flex flex-col border-t border-line">
            {data.messages.map((message, index) => (
              <li key={message.id} className={cn("animate-fade border-b border-line py-5", stagger(index), message.internal && "border-l-2 border-l-warn bg-warn-soft/40 pl-4")}>
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-medium text-ink">{message.author}</span>
                  {message.fromStaff ? <Badge tone="info">{t("team")}</Badge> : null}
                  {message.internal ? (
                    <Badge tone="warning">
                      {t("internalNote")}
                    </Badge>
                  ) : null}
                  <span className="text-muted">{date(message.createdAt, locale)}</span>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink">{message.body}</p>
                {message.files.length ? (
                  <ul className="mt-3 flex flex-col gap-1">
                    {message.files.map((file) => (
                      <li key={file.id}>
                        <a href={`/api/v1/files/${file.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
                          <FileText className="size-4" aria-hidden="true" />
                          {file.name}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
          {canReply && data.status !== "CLOSED" ? <ReplyForm ticketId={data.id} /> : null}
          {data.status === "CLOSED" ? <Notice tone="info">{t("closedNotice")}</Notice> : null}
        </div>

        <aside className="flex flex-col gap-8">
          <Block title={t("member")}>
            <Details
              rows={[
                { label: t("member"), value: <Person user={data.user} /> },
                { label: t("country"), value: countryLabel(data.user.country, locale) },
                { label: t("accountStatus"), value: <Status kind="user" value={data.user.status} /> },
                { label: t("risk"), value: <Status kind="risk" value={data.user.riskLevel} /> },
                { label: t("category"), value: category(data.category) },
                { label: t("related"), value: data.withdrawalId ? <AdminLink href={`/withdrawals/${data.withdrawalId}`}>{t("withdrawal")}</AdminLink> : data.conversionId ? <AdminLink href={`/conversions/${data.conversionId}`}>{t("conversion")}</AdminLink> : "—" },
                { label: t("opened"), value: <When value={data.createdAt} /> },
              ]}
            />
          </Block>
          {canReply ? (
            <Block title={t("handling")}>
              <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                  {t("status")}
                  <Select value={data.status} onChange={(event) => void patch({ status: event.target.value }, t("saved"))}>
                    {statusOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                  {t("priority")}
                  <Select value={data.priority} onChange={(event) => void patch({ priority: event.target.value }, t("saved"))}>
                    {priorityOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                </label>
                <div className="flex flex-wrap gap-2">
                  {mine ? (
                    <Button size="sm" variant="secondary" onClick={() => void patch({ agentId: null }, t("unassigned"))}>
                      <UserMinus />
                      {t("unassign")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => void patch({ agentId: session.userId }, t("assignedToYou"))}>
                      <UserCheck />
                      {t("assignMe")}
                    </Button>
                  )}
                  {data.escalatedAt ? null : (
                    <Button size="sm" variant="secondary" onClick={() => void patch({ escalate: true }, t("escalatedDone"))}>
                      <ArrowUpRight />
                      {t("escalate")}
                    </Button>
                  )}
                </div>
                <p className="text-[13px] text-muted">{data.agent ? t("handledBy", { name: data.agent.profile?.firstName ?? "—" }) : t("nobody")}</p>
              </div>
            </Block>
          ) : null}
        </aside>
      </div>
    </>
  );
}

/**
 * Réponse au membre ou note interne. Une note interne n'est jamais envoyée
 * ni montrée au membre ; elle reste visible de toute l'équipe.
 */
function ReplyForm({ ticketId }: { ticketId: string }) {
  const t = useTranslations("admin.support");
  const tCommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  const form = useZodForm(adminReplySchema, { message: "", fileIds: [], internal: false });
  // Pièces déposées par la personne qui répond : l'API vérifie qu'elle en est
  // bien l'autrice avant de les rattacher au message.
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const submit = useSubmit(form, (values) => api(`/admin/tickets/${ticketId}/messages`, { method: "POST", body: values }), { success: t("sent"), refresh: ["/admin/tickets", "/admin/queues"] });
  const error = form.formState.errors.message?.message;
  const close = () => {
    form.reset({ message: "", fileIds: [], internal: false });
    setFiles([]);
    setOpen(false);
  };
  // La zone de réponse s'ouvre au clic : rien ne réclame une saisie à l'arrivée sur la demande.
  if (!open) {
    return (
      <div>
        <Button size="sm" onClick={() => setOpen(true)}>
          <Reply />
          {t("reply")}
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={submit(close)} className="animate-fade flex flex-col gap-3" noValidate>
      <label htmlFor="reply" className="text-sm font-medium text-ink">
        {t("reply")}
      </label>
      <Textarea id="reply" rows={5} aria-invalid={error ? true : undefined} {...form.register("message")} />
      <Uploads
        purpose="support"
        files={files}
        label={t("attachments")}
        hint={t("attachmentsHint")}
        onChange={(next) => {
          setFiles(next);
          form.setValue("fileIds", next.map((file) => file.id), { shouldDirty: true });
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <Checkbox {...form.register("internal")} />
          {t("asInternal")}
        </label>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" disabled={form.formState.isSubmitting} onClick={close}>
            {tCommon("cancel")}
          </Button>
          <Button type="submit" size="sm" pending={form.formState.isSubmitting}>
            <Send />
            {t("send")}
          </Button>
        </div>
      </div>
    </form>
  );
}

/* --- Contestations (CDC 15.3) ---------------------------------------------- */

export function DisputesScreen() {
  const t = useTranslations("admin.disputes");
  const list = useList<DisputeRow>("/admin/disputes", ["status"], 10);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <ChoiceFilter label={t("status")} name="status" options={useStatusOptions("dispute", ["OPEN", "UNDER_REVIEW", "ACCEPTED", "REJECTED"])} />
      </Filters>
      {list.error && !list.rows ? <ErrorState error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.rows ? <RowsSkeleton /> : null}
      {list.rows && !list.rows.length ? <Empty icon={<Gavel />} title={t("empty")} /> : null}
      {list.rows?.length ? (
        <ol className={cn("border-t border-line", list.stale && "opacity-50")}>
          {list.rows.map((row, index) => (
            <Dispute key={row.id} row={row} index={index} />
          ))}
        </ol>
      ) : null}
      {list.pagination && list.rows?.length ? <Pagination {...list.pagination} /> : null}
    </>
  );
}

function Dispute({ row, index }: { row: DisputeRow; index: number }) {
  const t = useTranslations("admin.disputes");
  const session = useSession();
  const open = row.status === "OPEN" || row.status === "UNDER_REVIEW";
  return (
    <li className={cn("animate-fade grid gap-4 border-b border-line py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]", stagger(index))}>
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Status kind="dispute" value={row.status} />
          <Mono className="text-xs">{row.reference}</Mono>
          <span className="text-[13px] text-muted">
            <When value={row.createdAt} relativeTime />
          </span>
        </div>
        <p className="font-medium text-ink">{row.subject}</p>
        <Person user={row.user} />
        {row.conversion ? (
          <p className="text-[13px] text-muted">
            <AdminLink href={`/conversions/${row.conversion.id}`}>{row.conversion.reference}</AdminLink> · {row.conversion.offerTitle} · <Money micros={row.conversion.grossMicros} />
          </p>
        ) : null}
        {row.withdrawalId ? (
          <p className="text-[13px]">
            <AdminLink href={`/withdrawals/${row.withdrawalId}`}>{t("withdrawal")}</AdminLink>
          </p>
        ) : null}
        {open && session.can("disputes.manage") ? <DecisionDialog row={row} /> : null}
      </div>
      <div className="min-w-0">
        <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{row.message}</p>
        {row.fileIds.length ? (
          <ul className="mt-3 flex flex-col gap-1">
            {row.fileIds.map((file, position) => (
              <li key={file}>
                <a href={`/api/v1/files/${file}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
                  <FileText className="size-4" aria-hidden="true" />
                  {t("attachment", { index: position + 1 })}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        {row.resolution ? (
          <Notice tone={row.status === "ACCEPTED" ? "success" : "info"} title={t("resolution")} className="mt-4">
            {row.resolution}
          </Notice>
        ) : null}
      </div>
    </li>
  );
}

/** Décision motivée ; une indemnisation éventuelle est créditée au membre et inscrite au registre. */
function DecisionDialog({ row }: { row: DisputeRow }) {
  const t = useTranslations("admin.disputes");
  return (
    <div>
      <FormDialog
        trigger={
          <Button size="sm">
            <Gavel />
            {t("decide")}
          </Button>
        }
        title={t("decide")}
        description={row.subject}
        schema={disputeDecisionSchema}
        defaults={{ decision: row.status === "OPEN" ? "UNDER_REVIEW" : "ACCEPTED", resolution: "", compensation: undefined }}
        onSubmit={(values) => api(`/admin/disputes/${row.id}/decision`, { method: "POST", body: values })}
        submitLabel={t("apply")}
        success={t("decided")}
        refresh={["/admin/disputes", "/admin/queues"]}
      >
        {(form) => (
          <>
            <SelectField form={form} name="decision" label={t("decision")} options={(["UNDER_REVIEW", "ACCEPTED", "REJECTED"] as const).map((value) => ({ value, label: t(`decisions.${value}`) }))} />
            <AreaField form={form} name="resolution" label={t("resolutionShown")} rows={4} />
            <TextField form={form} name="compensation" label={t("compensation")} hint={t("compensationHint")} optional />
          </>
        )}
      </FormDialog>
    </div>
  );
}

/* --- Messages du formulaire de contact (CDC 15.4) -------------------------- */

export function ContactsScreen() {
  const t = useTranslations("admin.contacts");
  const locale = useLocale();
  const session = useSession();
  const { attempt } = useAdminAction();
  const list = useList<ContactRow>("/admin/content/contacts", ["handled"], 20);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Filters>
        <ChoiceFilter
          label={t("state")}
          name="handled"
          options={[
            { value: "false", label: t("toHandle") },
            { value: "true", label: t("handled") },
          ]}
        />
      </Filters>
      {list.error && !list.rows ? <ErrorState error={list.error} onRetry={list.reload} /> : null}
      {list.loading && !list.rows ? <RowsSkeleton /> : null}
      {list.rows && !list.rows.length ? <Empty icon={<Mail />} title={t("empty")} /> : null}
      {list.rows?.length ? (
        <ol className={cn("border-t border-line", list.stale && "opacity-50")}>
          {list.rows.map((row, index) => (
            <li key={row.id} className={cn("animate-fade grid gap-3 border-b border-line py-5 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)_auto] lg:gap-6", stagger(index))}>
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{row.name}</p>
                <a href={`mailto:${row.email}`} className="block truncate text-[13px] text-accent hover:underline">
                  {row.email}
                </a>
                <p className="mt-1 text-xs text-muted">
                  {row.topic} · <When value={row.createdAt} relativeTime />
                </p>
              </div>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{row.message}</p>
              <div className="flex items-start lg:justify-end">
                {row.handledAt ? (
                  <span className="inline-flex items-center gap-1.5 text-[13px] text-muted">
                    <CheckCheck className="size-4" aria-hidden="true" />
                    {t("handledOn", { date: date(row.handledAt, locale, "day") })}
                  </span>
                ) : session.can("support.reply") ? (
                  <Button size="sm" variant="secondary" onClick={() => void attempt(() => api(`/admin/content/contacts/${row.id}/handled`, { method: "POST" }), { success: t("marked"), refresh: ["/admin/content/contacts", "/admin/queues"] })}>
                    <CheckCheck />
                    {t("markHandled")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {list.pagination && list.rows?.length ? <Pagination {...list.pagination} /> : null}
    </>
  );
}

"use client";

import { Button, Dialog, DialogActions, DialogContent, Field, Select, Textarea, cn, stagger } from "@taskora/ui";
import { disputeSchema } from "@taskora/validation";
import { Plus, Scale } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { Empty, ErrorState, RowsSkeleton, Status } from "@/components/app/data";
import { Uploads, type UploadedFile } from "@/components/member/uploads";
import { api } from "@/lib/api";
import type { Conversions, Disputes, MissionHistory, Withdrawals } from "@/lib/api-types";
import { date } from "@/lib/format";
import { useFieldError } from "@/lib/forms";
import { useAction, useApi } from "@/lib/hooks";
import { useSearch } from "@/lib/search";

const SUBJECTS = ["CONVERSION", "SUBMISSION", "WITHDRAWAL", "ACCOUNT"] as const;
type Subject = (typeof SUBJECTS)[number];
const FIELD: Record<Exclude<Subject, "ACCOUNT">, "conversionId" | "submissionId" | "withdrawalId"> = { CONVERSION: "conversionId", SUBMISSION: "submissionId", WITHDRAWAL: "withdrawalId" };

/** Éléments qu'il est possible de contester pour un objet donné : seules les décisions défavorables. */
function useCandidates(subject: Subject) {
  const locale = useLocale();
  const conversions = useApi<Conversions>(subject === "CONVERSION" ? "/conversions?perPage=100" : null);
  const history = useApi<MissionHistory>(subject === "SUBMISSION" ? "/offers/history?status=REJECTED&perPage=100" : null);
  const withdrawals = useApi<Withdrawals>(subject === "WITHDRAWAL" ? "/withdrawals?perPage=100" : null);
  if (subject === "CONVERSION") {
    return (conversions.data?.items ?? []).filter((item) => (item.status === "REJECTED" || item.status === "REVERSED") && !item.contested).map((item) => ({ id: item.id, label: `${item.reference} · ${item.title}` }));
  }
  if (subject === "SUBMISSION") {
    return (history.data?.items ?? []).filter((item) => item.submission?.status === "REJECTED").map((item) => ({ id: item.submission!.id, label: item.offer.title }));
  }
  if (subject === "WITHDRAWAL") {
    return (withdrawals.data?.items ?? []).filter((item) => item.status === "REJECTED" || item.status === "FAILED").map((item) => ({ id: item.id, label: `${item.reference} · ${date(item.createdAt, locale, "day")}` }));
  }
  return [];
}

function NewDispute({ open, onOpenChange, initial }: { open: boolean; onOpenChange: (open: boolean) => void; initial: { subject: Subject; itemId: string } }) {
  const t = useTranslations("member.disputes");
  const tCommon = useTranslations("common");
  const fieldError = useFieldError();
  const { run, pending } = useAction();
  const [subject, setSubject] = useState<Subject>(initial.subject);
  const [itemId, setItemId] = useState(initial.itemId);
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const candidates = useCandidates(subject);
  // L'élément arrivé par l'adresse (depuis l'historique ou un retrait) reste proposé même s'il n'est pas dans la première page.
  const options = itemId && !candidates.some((item) => item.id === itemId) ? [{ id: itemId, label: itemId }, ...candidates] : candidates;

  const submit = async () => {
    const body = { subject, message, fileIds: files.map((file) => file.id), ...(subject !== "ACCOUNT" && itemId ? { [FIELD[subject]]: itemId } : {}) };
    const parsed = disputeSchema.safeParse(body);
    if (!parsed.success) {
      setIssues(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0] ?? ""), issue.message])));
      return;
    }
    setIssues({});
    const created = await run(() => api("/disputes", { body: parsed.data }), { success: t("form.created"), refresh: ["/disputes", "/conversions", "/offers/history"] });
    if (created) {
      setMessage("");
      setFiles([]);
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide title={t("new")} description={t("description")} closeLabel={tCommon("close")}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Field label={t("form.subject")} error={fieldError(issues.subject)}>
            {(props) => (
              <Select
                value={subject}
                onChange={(event) => {
                  setSubject(event.target.value as Subject);
                  setItemId("");
                }}
                {...props}
              >
                {SUBJECTS.map((value) => (
                  <option key={value} value={value}>
                    {t(`subjects.${value}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {subject !== "ACCOUNT" ? (
            <Field label={t("form.item")} hint={options.length ? undefined : t("form.none")}>
              {(props) => (
                <Select value={itemId} onChange={(event) => setItemId(event.target.value)} disabled={!options.length} {...props}>
                  <option value="">{t("form.choose")}</option>
                  {options.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ) : null}
          <Field label={t("form.message")} hint={t("form.messageHint")} error={fieldError(issues.message)}>
            {(props) => <Textarea rows={6} maxLength={3000} value={message} onChange={(event) => setMessage(event.target.value)} {...props} />}
          </Field>
          <Uploads purpose="support" files={files} onChange={setFiles} label={t("form.files")} />
          <DialogActions>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" pending={pending} disabled={subject !== "ACCOUNT" && !itemId}>
              {t("form.submit")}
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function DisputesPage() {
  const t = useTranslations("member.disputes");
  const locale = useLocale();
  const { get } = useSearch();
  const list = useApi<Disputes>("/disputes");
  const presetSubject = (SUBJECTS as readonly string[]).includes(get("subject")) ? (get("subject") as Subject) : "CONVERSION";
  const presetItem = get("conversionId") || get("submissionId") || get("withdrawalId");
  const [open, setOpen] = useState(Boolean(get("subject")));
  const data = list.data;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus />
            {t("new")}
          </Button>
        }
      />
      {list.error && !data ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !data ? (
        <RowsSkeleton rows={4} />
      ) : !data.length ? (
        <Empty icon={<Scale />} title={t("empty")} />
      ) : (
        <ul className="border-t border-line">
          {data.map((item, index) => (
            <li key={item.id} className={cn("animate-rise border-b border-line py-5", stagger(index))}>
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium text-ink">
                    {t.has(`subjects.${item.subject}` as Parameters<typeof t>[0]) ? t(`subjects.${item.subject}` as Parameters<typeof t>[0]) : item.subject}
                    {item.conversion ? <span className="font-normal text-muted">{` · ${item.conversion.offerTitle}`}</span> : null}
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    <span className="font-mono">{item.reference}</span> · {date(item.createdAt, locale)}
                  </p>
                </div>
                <Status kind="dispute" value={item.status} />
              </div>
              <p className="mt-3 max-w-[68ch] whitespace-pre-line text-sm text-ink-2">{item.message}</p>
              {item.resolution ? (
                <div className="mt-3 max-w-[68ch] rounded-md bg-surface px-4 py-3">
                  <p className="text-[13px] font-medium text-ink">
                    {t("columns.resolution")}
                    {item.resolvedAt ? <span className="font-normal text-muted">{` · ${date(item.resolvedAt, locale)}`}</span> : null}
                  </p>
                  <p className="mt-1 whitespace-pre-line text-sm text-ink-2">{item.resolution}</p>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <NewDispute key={`${presetSubject}:${presetItem}`} open={open} onOpenChange={setOpen} initial={{ subject: presetSubject, itemId: presetItem }} />
    </>
  );
}

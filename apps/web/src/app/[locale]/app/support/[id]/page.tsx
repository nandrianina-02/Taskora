"use client";

import { Button, Notice, Textarea } from "@taskora/ui";
import { Archive, ArrowLeft, FileText, Reply, Send } from "lucide-react";
import NextLink from "next/link";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { ConfirmAction } from "@/components/app/confirm";
import { ErrorState, RowsSkeleton, Status } from "@/components/app/data";
import { Uploads, type UploadedFile } from "@/components/member/uploads";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/api-types";
import { date } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";

export default function TicketPage() {
  const t = useTranslations("member.support.thread");
  const tSupport = useTranslations("member.support");
  const tCategory = useTranslations("ticketCategories");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const { id } = useParams<{ id: string }>();
  const ticket = useApi<Ticket>(`/support/tickets/${id}`);
  const { attempt, pending } = useAction();
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  // La zone de réponse s'ouvre au clic : on lit d'abord l'échange.
  const [replying, setReplying] = useState(false);
  const data = ticket.data;

  const back = (
    <NextLink href={`/${locale}/app/support`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("back")}
    </NextLink>
  );
  if (ticket.error && !data) {
    return (
      <>
        <PageHeader back={back} title={tSupport("title")} />
        <ErrorState error={ticket.error} onRetry={ticket.reload} />
      </>
    );
  }
  if (!data) return <RowsSkeleton rows={5} />;
  const closed = data.status === "CLOSED" || data.status === "RESOLVED";
  const category = data.category as Parameters<typeof tCategory>[0];

  const close = () => {
    setMessage("");
    setFiles([]);
    setReplying(false);
  };
  const send = async () => {
    // La réponse de l'API est vide (204) : seule l'issue de l'écriture dit s'il faut vider le champ.
    const ok = await attempt(() => api(`/support/tickets/${data.id}/messages`, { body: { message: message.trim(), fileIds: files.map((file) => file.id) } }), { success: t("sent"), refresh: "/support" });
    if (ok) {
      close();
    }
  };

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {data.subject}
            <Status kind="ticket" value={data.status} />
          </span>
        }
        description={`${data.reference} · ${tCategory.has(category) ? tCategory(category) : data.category} · ${date(data.createdAt, locale)}`}
        actions={
          !closed ? (
            <ConfirmAction
              trigger={
                <Button variant="secondary">
                  <Archive />
                  {t("close")}
                </Button>
              }
              title={t("closeTitle")}
              description={t("closeBody")}
              confirmLabel={t("close")}
              onConfirm={() => attempt(() => api(`/support/tickets/${data.id}/close`, { method: "POST" }), { refresh: "/support" })}
            />
          ) : null
        }
      />

      <ol className="flex max-w-3xl flex-col">
        {data.messages
          .filter((item) => !item.internal)
          .map((item) => (
            <li key={item.id} className="animate-fade border-b border-line py-4 last:border-b-0">
              <p className="flex flex-wrap items-baseline gap-x-3 text-[13px]">
                <span className="font-medium text-ink">{item.fromStaff ? t("staff") : t("you")}</span>
                {item.fromStaff && item.author ? <span className="text-muted">{item.author}</span> : null}
                <span className="text-muted">{date(item.createdAt, locale)}</span>
              </p>
              <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{item.body}</p>
              {item.files.length ? (
                <ul className="mt-3 flex flex-wrap gap-3">
                  {item.files.map((file) => (
                    <li key={file.id}>
                      <a href={`/api/v1/files/${file.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[13px] text-accent hover:underline">
                        <FileText className="size-3.5" aria-hidden="true" />
                        {file.name}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
      </ol>

      <div className="mt-8 max-w-3xl border-t border-line pt-6">
        {closed ? (
          <Notice tone="info">
            {t("closed")}{" "}
            <NextLink href={`/${locale}/app/support/new`} className="font-medium text-accent hover:underline">
              {tSupport("new")}
            </NextLink>
          </Notice>
        ) : !replying ? (
          <Button onClick={() => setReplying(true)}>
            <Reply />
            {t("replyAction")}
          </Button>
        ) : (
          <form
            className="animate-fade flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (message.trim()) void send();
            }}
          >
            <label htmlFor="reply" className="text-sm font-medium text-ink">
              {t("reply")}
            </label>
            <Textarea id="reply" rows={5} maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} />
            <Uploads purpose="support" files={files} onChange={setFiles} label={tSupport("form.files")} hint={tSupport("form.filesHint")} />
            <div className="flex gap-2">
              <Button type="button" variant="ghost" disabled={pending} onClick={close}>
                {tCommon("cancel")}
              </Button>
              <Button type="submit" pending={pending} disabled={!message.trim()}>
                <Send />
                {t("send")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}

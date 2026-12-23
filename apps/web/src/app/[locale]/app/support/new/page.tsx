"use client";

import { Button, Field, Input, Select, Textarea } from "@taskora/ui";
import { TICKET_CATEGORIES } from "@taskora/shared";
import { ticketSchema } from "@taskora/validation";
import { ArrowLeft, Send } from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { TicketTips } from "@/components/member/support-help";
import { Uploads, type UploadedFile } from "@/components/member/uploads";
import { api } from "@/lib/api";
import { applyServerErrors, useFieldError, useZodForm } from "@/lib/forms";
import { useAction } from "@/lib/hooks";
import { useSearch } from "@/lib/search";

const UUID = /^[0-9a-f-]{36}$/i;

export default function NewTicketPage() {
  const t = useTranslations("member.support");
  const tCategory = useTranslations("ticketCategories");
  const locale = useLocale();
  const router = useRouter();
  const fieldError = useFieldError();
  const { get } = useSearch();
  const { run, fail, pending } = useAction();
  const [files, setFiles] = useState<UploadedFile[]>([]);
  // Une demande ouverte depuis un retrait ou une mission arrive pré-remplie et rattachée à l'élément (CDC 15.1).
  const preset = get("category");
  const withdrawalId = UUID.test(get("withdrawalId")) ? get("withdrawalId") : undefined;
  const conversionId = UUID.test(get("conversionId")) ? get("conversionId") : undefined;
  const form = useZodForm(ticketSchema, {
    category: (TICKET_CATEGORIES as readonly string[]).includes(preset) ? (preset as (typeof TICKET_CATEGORIES)[number]) : "ACCOUNT",
    subject: get("subject").slice(0, 150),
    message: "",
    fileIds: [],
    withdrawalId,
    conversionId,
  });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      const created = await run(() => api<{ id: string; reference: string }>("/support/tickets", { body: { ...values, fileIds: files.map((file) => file.id) } }), { quiet: true, refresh: "/support" });
      if (created) {
        router.push(`/${locale}/app/support/${created.id}`);
      }
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });

  return (
    <>
      <PageHeader
        back={
          <NextLink href={`/${locale}/app/support`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("thread.back")}
          </NextLink>
        }
        title={t("form.title")}
      />
      <div className="grid gap-10 lg:grid-cols-[minmax(0,42rem)_minmax(0,320px)] lg:justify-between">
      <form onSubmit={submit} noValidate className="animate-rise flex min-w-0 flex-col gap-5">
        {withdrawalId || conversionId ? <p className="text-sm text-muted">{t("form.linked", { item: get("subject") || (withdrawalId ?? conversionId ?? "") })}</p> : null}
        <Field label={t("form.category")} error={fieldError(errors.category?.message)}>
          {(props) => (
            <Select {...props} {...form.register("category")}>
              {TICKET_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {tCategory(category)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("form.subject")} error={fieldError(errors.subject?.message)}>
          {(props) => <Input maxLength={150} {...props} {...form.register("subject")} />}
        </Field>
        <Field label={t("form.message")} hint={t("form.messageHint")} error={fieldError(errors.message?.message)}>
          {(props) => <Textarea rows={8} maxLength={5000} {...props} {...form.register("message")} />}
        </Field>
        <Uploads purpose="support" files={files} onChange={setFiles} label={t("form.files")} hint={t("form.filesHint")} />
        <div>
          <Button type="submit" pending={pending}>
            <Send />
            {t("form.submit")}
          </Button>
        </div>
      </form>
      <TicketTips />
      </div>
    </>
  );
}

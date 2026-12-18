"use client";

import { Badge, Button, Checkbox, Dialog, DialogActions, DialogContent, Field, Input, Notice, Select, cn, stagger } from "@taskora/ui";
import { withdrawalMethodSchema } from "@taskora/validation";
import { ArrowLeft, CreditCard, Plus, ShieldCheck, Star, Trash2 } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { ConfirmAction } from "@/components/app/confirm";
import { Empty, ErrorState, RowsSkeleton } from "@/components/app/data";
import { useAccount } from "@/components/member/shell";
import { channelName } from "@/components/member/withdrawals";
import { api } from "@/lib/api";
import type { Channels, Methods } from "@/lib/api-types";
import { date, percent, usd } from "@/lib/format";
import { applyServerErrors, useFieldError, useZodForm } from "@/lib/forms";
import { useNow } from "@/lib/client";
import { useAction, useApi } from "@/lib/hooks";

function AddMethod({ channels, open, onOpenChange }: { channels: Channels; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("member.withdrawals.methodsPage");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const fieldError = useFieldError();
  const account = useAccount();
  const { run, fail, pending } = useAction();
  const form = useZodForm(withdrawalMethodSchema, { channelCode: channels[0]?.code ?? "", holderName: "", destination: "", label: "", isPrimary: false, password: "", code: "" });
  const { errors } = form.formState;
  const channel = channels.find((item) => item.code === form.watch("channelCode")) ?? channels[0];
  const destinationKey = `destinations.${channel?.destinationType ?? "PHONE_MVOLA"}` as Parameters<typeof t>[0];

  const submit = form.handleSubmit(async (values) => {
    const body = { ...values, label: values.label || undefined, password: values.password || undefined, code: values.code || undefined };
    try {
      await run(() => api("/withdrawals/methods", { body }), { quiet: true, success: t("added"), refresh: ["/withdrawals"] });
      form.reset();
      onOpenChange(false);
    } catch (error) {
      if (!applyServerErrors(form as never, error)) fail(error);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("add")} description={t("security")} closeLabel={tCommon("close")}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label={t("channel")} error={fieldError(errors.channelCode?.message)}>
            {(props) => (
              <Select {...props} {...form.register("channelCode")}>
                {channels.map((item) => (
                  <option key={item.code} value={item.code}>
                    {channelName(item, locale)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {channel ? (
            <p className="-mt-2 text-[13px] text-muted">
              {[t("minimum", { amount: usd(channel.minMicros, locale) }), t("fees", { fees: [channel.feeFixedMicros !== "0" ? usd(channel.feeFixedMicros, locale) : null, channel.feeBps ? percent(channel.feeBps, locale) : null].filter(Boolean).join(" + ") || "0" }), locale === "fr" ? channel.noteFr : channel.noteEn].filter(Boolean).join(" · ")}
            </p>
          ) : null}
          <Field label={t("holder")} hint={t("holderHint")} error={fieldError(errors.holderName?.message)}>
            {(props) => <Input autoComplete="name" {...props} {...form.register("holderName")} />}
          </Field>
          <Field label={t("destination")} hint={t(destinationKey)} error={fieldError(errors.destination?.message)}>
            {(props) => <Input autoComplete="off" spellCheck={false} className="font-mono" {...props} {...form.register("destination")} />}
          </Field>
          <Field label={t("label")} optional={tCommon("optional")} error={fieldError(errors.label?.message)}>
            {(props) => <Input maxLength={60} {...props} {...form.register("label")} />}
          </Field>
          <label className="flex items-center gap-3 text-sm text-ink">
            <Checkbox {...form.register("isPrimary")} />
            {t("primary")}
          </label>
          <div className="border-t border-line pt-4">
            <p className="mb-3 text-[13px] text-muted">{t("reauth")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {account.data?.hasPassword ? (
                <Field label={t("password")} error={fieldError(errors.password?.message)}>
                  {(props) => <Input type="password" autoComplete="current-password" {...props} {...form.register("password")} />}
                </Field>
              ) : null}
              {account.data?.mfaEnabled ? (
                <Field label={t("code")} error={fieldError(errors.code?.message)}>
                  {(props) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={20} {...props} {...form.register("code")} />}
                </Field>
              ) : null}
            </div>
          </div>
          <DialogActions>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              {tCommon("cancel")}
            </Button>
            <Button type="submit" pending={pending}>
              {t("save")}
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function MethodsPage() {
  const t = useTranslations("member.withdrawals.methodsPage");
  const tWithdrawals = useTranslations("member.withdrawals");
  const locale = useLocale();
  const methods = useApi<Methods>("/withdrawals/methods");
  const channels = useApi<Channels>("/withdrawals/channels");
  const { run, attempt } = useAction();
  const [open, setOpen] = useState(false);
  const now = useNow();

  return (
    <>
      <PageHeader
        back={
          <NextLink href={`/${locale}/app/withdrawals`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden="true" />
            {tWithdrawals("detail.back")}
          </NextLink>
        }
        title={t("title")}
        description={t("description")}
        actions={
          channels.data?.length ? (
            <Button onClick={() => setOpen(true)}>
              <Plus />
              {t("add")}
            </Button>
          ) : null
        }
      />
      {channels.data && !channels.data.length ? (
        <Notice tone="info" className="mb-8">
          {t("noChannel")}
        </Notice>
      ) : null}
      <p className="animate-rise mb-6 flex items-start gap-2 text-sm text-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {t("security")}
      </p>
      {methods.error && !methods.data ? (
        <ErrorState error={methods.error} onRetry={methods.reload} />
      ) : !methods.data ? (
        <RowsSkeleton rows={3} />
      ) : !methods.data.length ? (
        <Empty icon={<CreditCard />} title={t("empty")} />
      ) : (
        <ul className="border-t border-line">
          {methods.data.map((method, index) => {
            const waiting = now > 0 && new Date(method.usableFrom).getTime() > now;
            return (
              <li key={method.id} className={cn("animate-rise flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-4", stagger(index))}>
                <CreditCard className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-ink">
                    {channelName(method, locale)}
                    {method.label ? <span className="font-normal text-muted">{method.label}</span> : null}
                    {method.isPrimary ? <Badge tone="info">{t("main")}</Badge> : null}
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted">
                    <span className="font-mono">{method.destination}</span> · {method.holderName}
                  </p>
                </div>
                {waiting ? <Badge tone="warning">{t("cooldown", { date: date(method.usableFrom, locale) })}</Badge> : <Badge tone="success">{t("usable")}</Badge>}
                <div className="flex gap-1">
                  {!method.isPrimary ? (
                    <Button variant="ghost" size="sm" onClick={() => void run(() => api(`/withdrawals/methods/${method.id}`, { method: "PATCH", body: { isPrimary: true } }), { refresh: "/withdrawals/methods" })}>
                      <Star />
                      {t("makePrimary")}
                    </Button>
                  ) : null}
                  <ConfirmAction
                    trigger={
                      <Button variant="ghost" size="sm" aria-label={t("remove")}>
                        <Trash2 />
                        <span className="sr-only sm:not-sr-only">{t("remove")}</span>
                      </Button>
                    }
                    title={t("removeTitle")}
                    description={t("removeBody")}
                    confirmLabel={t("remove")}
                    danger
                    onConfirm={() => attempt(() => api(`/withdrawals/methods/${method.id}`, { method: "DELETE" }), { success: t("removed"), refresh: "/withdrawals" })}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {channels.data?.length ? <AddMethod channels={channels.data} open={open} onOpenChange={setOpen} /> : null}
    </>
  );
}

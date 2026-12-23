"use client";

import { Button, cn } from "@taskora/ui";
import { ArrowLeft, LifeBuoy, Receipt, Scale, XCircle } from "lucide-react";
import NextLink from "next/link";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Block, Details, PageHeader } from "@/components/app/page";
import { ConfirmAction } from "@/components/app/confirm";
import { ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import { channelName } from "@/components/member/withdrawals";
import { ProgressSteps } from "@/components/progress-steps";
import { api } from "@/lib/api";
import type { Withdrawal } from "@/lib/api-types";
import { date } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";

const CANCELLABLE = ["REQUESTED", "IN_REVIEW"];
const CONTESTABLE = ["REJECTED", "FAILED"];
/** Étape du suivi atteinte par chaque statut : demandé, vérification, envoi, payé. */
const STEP: Record<string, number> = { REQUESTED: 0, IN_REVIEW: 1, APPROVED: 2, PROCESSING: 2, PAID: 3 };
const STOPPED = ["FAILED", "REJECTED", "CANCELLED"];

export default function WithdrawalPage() {
  const t = useTranslations("member.withdrawals.detail");
  const tStatus = useTranslations("status.withdrawal");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const { id } = useParams<{ id: string }>();
  const withdrawal = useApi<Withdrawal>(`/withdrawals/${id}`);
  const { attempt } = useAction();
  const data = withdrawal.data;

  const back = (
    <NextLink href={`/${locale}/app/withdrawals`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("back")}
    </NextLink>
  );
  if (withdrawal.error && !data) {
    return (
      <>
        <PageHeader back={back} title={tCommon("details")} />
        <ErrorState error={withdrawal.error} onRetry={withdrawal.reload} />
      </>
    );
  }
  if (!data) return <RowsSkeleton rows={6} />;

  const timeline = [{ id: "created", createdAt: data.createdAt, label: t("requested") }, ...data.events.filter((event) => event.toStatus !== "REQUESTED").map((event) => ({ id: event.id, createdAt: event.createdAt, label: tStatus.has(event.toStatus as Parameters<typeof tStatus>[0]) ? tStatus(event.toStatus as Parameters<typeof tStatus>[0]) : event.toStatus }))];

  return (
    <>
      <PageHeader
        back={back}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {t("title", { reference: data.reference })}
            <Status kind="withdrawal" value={data.status} />
          </span>
        }
        description={`${channelName(data.channel, locale)} · ${date(data.createdAt, locale, "long")}`}
        actions={
          <>
            <Button asChild variant="secondary">
              <a href={`/api/v1/withdrawals/${data.id}/receipt`} download>
                <Receipt />
                {t("receipt")}
              </a>
            </Button>
            {CANCELLABLE.includes(data.status) ? (
              <ConfirmAction
                trigger={
                  <Button variant="danger-outline">
                    <XCircle />
                    {t("cancel")}
                  </Button>
                }
                title={t("cancelTitle")}
                description={t("cancelBody")}
                confirmLabel={t("cancel")}
                danger
                onConfirm={() => attempt(() => api(`/withdrawals/${data.id}/cancel`, { method: "POST" }), { success: t("cancelled"), refresh: ["/withdrawals", "/wallet"] })}
              />
            ) : null}
          </>
        }
      />

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-10">
          {/* Un retrait arrêté s'affiche à l'étape réellement atteinte, d'après l'historique. */}
          <ProgressSteps
            label={t("progress")}
            steps={[t("steps.requested"), t("steps.review"), t("steps.sending"), t("steps.paid")]}
            current={STOPPED.includes(data.status) ? Math.max(0, ...data.events.map((event) => STEP[event.toStatus] ?? 0)) : (STEP[data.status] ?? 0)}
            failed={STOPPED.includes(data.status)}
            celebrate={{ key: `withdrawal-paid:${data.id}`, at: data.events.findLast((event) => event.toStatus === "PAID")?.createdAt ?? data.createdAt }}
          />
          <section className="animate-rise">
            <p className="text-[13px] text-muted">{t("payout")}</p>
            <p className="tabular mt-1 font-display text-4xl font-bold text-ink">{`${data.payoutAmount} ${data.payoutCurrency}`}</p>
            {data.rejectionReason ? <p className="mt-3 text-sm text-danger">{`${t("reason")} : ${data.rejectionReason}`}</p> : null}
          </section>
          <Details
            className="animate-rise stagger-1"
            rows={[
              { label: t("amount"), value: <Money micros={data.amountMicros} /> },
              { label: t("fee"), value: <Money micros={data.feeMicros} /> },
              { label: t("net"), value: <Money micros={data.netMicros} className="font-medium" /> },
              { label: t("rate"), value: data.rateApplied ? `1 USD = ${data.rateApplied} ${data.payoutCurrency}` : "—", hidden: data.payoutCurrency === "USD" },
              { label: t("rateSource"), value: data.exchangeRate ? `${data.exchangeRate.source} · ${date(data.exchangeRate.fetchedAt, locale)}` : "—", hidden: !data.exchangeRate },
              { label: t("holder"), value: data.holderName },
              { label: t("destination"), value: <span className="font-mono text-xs">{data.destinationMask}</span> },
              { label: t("eta"), value: data.channel ? tCommon("hours", { count: data.channel.etaHours }) : "—" },
              { label: t("paidAt"), value: date(data.paidAt, locale, "long"), hidden: !data.paidAt },
              { label: t("providerRef"), value: <span className="font-mono text-xs">{data.payment?.providerRef}</span>, hidden: !data.payment?.providerRef },
            ]}
          />
        </div>

        <aside className="flex flex-col gap-10">
          <Block title={t("timeline")}>
            <ol className="relative ml-1.5 border-l border-line">
              {timeline.map((step, index) => (
                <li key={step.id} className="relative pb-5 pl-5 last:pb-0">
                  <span className={cn("absolute -left-[5px] top-1.5 size-[9px] rounded-full border-2 border-canvas", index === timeline.length - 1 ? "bg-accent" : "bg-line-strong")} aria-hidden="true" />
                  <p className="text-sm text-ink">{step.label}</p>
                  <p className="text-xs text-muted">{date(step.createdAt, locale)}</p>
                </li>
              ))}
            </ol>
          </Block>
          <Block title={t("help")}>
            <div className="flex flex-col items-start gap-2">
              <NextLink href={`/${locale}/app/support/new?category=WITHDRAWAL&withdrawalId=${data.id}&subject=${encodeURIComponent(data.reference)}`} className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
                <LifeBuoy className="size-4" aria-hidden="true" />
                {t("ticket")}
              </NextLink>
              {CONTESTABLE.includes(data.status) ? (
                <NextLink href={`/${locale}/app/disputes?subject=WITHDRAWAL&withdrawalId=${data.id}`} className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
                  <Scale className="size-4" aria-hidden="true" />
                  {t("dispute")}
                </NextLink>
              ) : null}
            </div>
          </Block>
        </aside>
      </div>
    </>
  );
}

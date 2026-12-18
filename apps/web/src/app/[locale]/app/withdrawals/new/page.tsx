"use client";

import { Button, Field, Input, Notice, Select, Spinner, toast } from "@taskora/ui";
import { withdrawalQuoteSchema } from "@taskora/validation";
import { ArrowLeft, Banknote, Plus } from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Details, PageHeader } from "@/components/app/page";
import { ErrorState, Money, RowsSkeleton } from "@/components/app/data";
import { useAccount } from "@/components/member/shell";
import { BlockerList, channelName } from "@/components/member/withdrawals";
import { api, ApiError } from "@/lib/api";
import type { Methods, Quote, Withdrawal, WalletSummary } from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { invalidate, useApi, useErrorText } from "@/lib/hooks";

/** Montant en dollars (« 12.50 ») à partir de micro-dollars, arrondi au cent inférieur. */
function toDollars(micros: string): string {
  const cents = BigInt(micros) / 10_000n;
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function NewWithdrawalPage() {
  const t = useTranslations("member.withdrawals");
  const locale = useLocale();
  const router = useRouter();
  const errorText = useErrorText();
  const account = useAccount();
  const methods = useApi<Methods>("/withdrawals/methods");
  const wallet = useApi<WalletSummary>("/wallet");
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  // Le devis est rattaché à la saisie qui l'a produit : pendant la pause de saisie, l'ancien n'est plus montré.
  const [quote, setQuote] = useState<{ key: string; result: Quote } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  // Clé gardée tant que la demande n'a pas abouti : un double envoi ou une
  // nouvelle tentative après une coupure réseau ne crée pas un second retrait (CDC 10.4).
  const [clientKey, setClientKey] = useState(newKey);

  const list = methods.data ?? [];
  const chosen = methodId || list.find((method) => method.isPrimary)?.id || list[0]?.id || "";
  const valid = withdrawalQuoteSchema.safeParse({ methodId: chosen, amount: amount.trim() }).success;
  const quoteKey = `${chosen}|${amount.trim()}`;

  // Devis recalculé après une courte pause dans la saisie, pas à chaque touche.
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoting(true);
      api<Quote>("/withdrawals/quote", { body: { methodId: chosen, amount: amount.trim() }, signal: controller.signal })
        .then(
          (result) => {
            setQuote({ key: `${chosen}|${amount.trim()}`, result });
            setQuoteError(null);
          },
          (error: unknown) => {
            if (controller.signal.aborted) return;
            setQuote(null);
            setQuoteError(error instanceof ApiError ? error : null);
          },
        )
        .finally(() => {
          if (!controller.signal.aborted) setQuoting(false);
        });
    }, 400);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [valid, chosen, amount]);

  const shownQuote = valid && quote?.key === quoteKey ? quote.result : null;
  const needsCode = Boolean(account.data?.mfaEnabled);
  const ready = valid && shownQuote && !shownQuote.blockers.length && !quoting && (!needsCode || code.trim().length >= 6);

  const submit = async () => {
    setPending(true);
    try {
      const created = await api<Withdrawal>("/withdrawals", { body: { methodId: chosen, amount: amount.trim(), clientKey, code: needsCode ? code.trim() : undefined } });
      toast.success(t("request.done", { reference: created.reference }));
      invalidate("/wallet");
      invalidate("/withdrawals");
      invalidate("/users/me");
      setClientKey(newKey());
      router.push(`/${locale}/app/withdrawals/${created.id}`);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setPending(false);
    }
  };

  const back = (
    <NextLink href={`/${locale}/app/withdrawals`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("detail.back")}
    </NextLink>
  );

  return (
    <>
      <PageHeader back={back} title={t("request.title")} />
      {methods.error && !methods.data ? (
        <ErrorState error={methods.error} onRetry={methods.reload} />
      ) : !methods.data ? (
        <RowsSkeleton rows={4} />
      ) : !list.length ? (
        <Notice tone="info" title={t("request.noMethod")}>
          <NextLink href={`/${locale}/app/withdrawals/methods`} className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
            <Plus className="size-4" aria-hidden="true" />
            {t("request.addMethod")}
          </NextLink>
        </Notice>
      ) : (
        <div className="grid gap-12 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
          <form
            className="animate-rise flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (ready) void submit();
            }}
          >
            <Field label={t("request.method")}>
              {(props) => (
                <Select value={chosen} onChange={(event) => setMethodId(event.target.value)} {...props}>
                  {list.map((method) => (
                    <option key={method.id} value={method.id}>
                      {`${channelName(method, locale)} · ${method.destination}${method.label ? ` (${method.label})` : ""}`}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t("request.amount")} hint={wallet.data ? t("request.available", { amount: usd(wallet.data.availableMicros, locale) }) : undefined}>
              {(props) => (
                <div className="flex gap-2">
                  <Input inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(event) => setAmount(event.target.value.replace(",", "."))} className="tabular" {...props} />
                  {wallet.data && wallet.data.availableMicros !== "0" ? (
                    <Button type="button" variant="secondary" className="shrink-0" onClick={() => setAmount(toDollars(wallet.data!.availableMicros))}>
                      {t("request.all", { amount: usd(wallet.data.availableMicros, locale) })}
                    </Button>
                  ) : null}
                </div>
              )}
            </Field>
            {needsCode ? (
              <Field label={t("request.code")} hint={t("request.codeHint")}>
                {(props) => <Input inputMode="numeric" autoComplete="one-time-code" maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} className="tabular w-48" {...props} />}
              </Field>
            ) : null}
            <div>
              <Button type="submit" size="lg" pending={pending} disabled={!ready}>
                <Banknote />
                {t("request.submit")}
              </Button>
            </div>
          </form>

          <section aria-live="polite" className="animate-rise stagger-1">
            {quoting ? (
              <p className="flex items-center gap-2 text-sm text-muted">
                <Spinner />
                {t("request.quote")}
              </p>
            ) : null}
            {quoteError && valid && !quoting ? <ErrorState error={quoteError} /> : null}
            {shownQuote && !quoting ? (
              <div className="flex flex-col gap-6">
                {shownQuote.blockers.length ? <BlockerList blockers={shownQuote.blockers} title={t("blockersTitle")} /> : null}
                <div>
                  <p className="text-[13px] text-muted">{t("request.receive")}</p>
                  <p className="tabular mt-1 font-display text-4xl font-bold text-ink">{`${shownQuote.payoutAmount} ${shownQuote.currency}`}</p>
                </div>
                <Details
                  rows={[
                    { label: t("detail.amount"), value: <Money micros={shownQuote.amountMicros} /> },
                    { label: t("request.fee"), value: <Money micros={shownQuote.feeMicros} /> },
                    { label: t("request.net"), value: <Money micros={shownQuote.netMicros} className="font-medium" /> },
                    {
                      label: t("detail.rate"),
                      value: t("request.rate", { rate: shownQuote.rate, currency: shownQuote.currency, source: shownQuote.rateSource, date: date(shownQuote.rateDate, locale, "day") }),
                      hidden: shownQuote.currency === "USD",
                    },
                    { label: t("detail.eta"), value: t("request.eta", { hours: shownQuote.etaHours }) },
                  ]}
                />
              </div>
            ) : null}
          </section>
        </div>
      )}
    </>
  );
}

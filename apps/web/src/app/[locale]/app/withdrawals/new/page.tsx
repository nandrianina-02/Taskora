"use client";

import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Notice,
  Spinner,
  cn,
  toast,
} from "@taskora/ui";
import { withdrawalQuoteSchema } from "@taskora/validation";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  Clock,
  Plus,
  Settings2,
} from "lucide-react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Details, PageHeader } from "@/components/app/page";
import { ErrorState, Money, RowsSkeleton } from "@/components/app/data";
import { useAccount } from "@/components/member/shell";
import { BlockerList, channelName } from "@/components/member/withdrawals";
import { api, ApiError } from "@/lib/api";
import type {
  Methods,
  Quote,
  Withdrawal,
  WalletSummary,
} from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { invalidate, useApi, useErrorText } from "@/lib/hooks";

type Method = Methods[number];
const STEPS = ["method", "amount", "review", "confirm"] as const;

/** Montant en dollars (« 12.50 ») à partir de micro-dollars, arrondi au cent inférieur. */
function toDollars(micros: string): string {
  const cents = BigInt(micros) / 10_000n;
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Frais d'un canal en une ligne : pourcentage, montant fixe, les deux, ou aucun. */
function useFeeText() {
  const t = useTranslations("member.withdrawals.request");
  const locale = useLocale();
  return (method: Method) => {
    const percent = new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", {
      maximumFractionDigits: 2,
    }).format(method.feeBps / 100);
    const fixed = usd(method.feeFixedMicros, locale);
    const hasFixed = method.feeFixedMicros !== "0";
    if (method.feeBps && hasFixed) return t("feeBoth", { percent, fixed });
    if (method.feeBps) return t("feePercent", { percent });
    if (hasFixed) return t("feeFixed", { fixed });
    return t("feeNone");
  };
}

/** Fil des étapes : numéro, libellé, coche une fois franchie. Sur téléphone, seule l'étape courante est nommée. */
function Stepper({ step }: { step: number }) {
  const t = useTranslations("member.withdrawals.request");
  return (
    <div className="animate-rise mb-8">
      <p className="mb-3 text-[13px] text-muted sm:hidden">
        {t("stepOf", { current: step + 1, total: STEPS.length })}
      </p>
      <ol className="flex items-center gap-2 sm:gap-3">
        {STEPS.map((key, index) => {
          const done = index < step;
          const current = index === step;
          return (
            <li
              key={key}
              className={cn(
                "flex min-w-0 items-center gap-2 sm:gap-3",
                index < STEPS.length - 1 && "flex-1",
              )}
              aria-current={current ? "step" : undefined}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold transition-colors duration-200",
                  done
                    ? "border-gain bg-gain text-canvas"
                    : current
                      ? "border-accent bg-accent-solid text-accent-ink"
                      : "border-line-strong text-muted",
                )}
              >
                {done ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  "truncate text-sm",
                  current ? "font-medium text-ink" : "text-muted",
                  !current && "hidden sm:inline",
                )}
              >
                {t(`steps.${key}`)}
              </span>
              {index < STEPS.length - 1 ? (
                <span
                  className={cn(
                    "h-px min-w-4 flex-1 transition-colors duration-200",
                    done ? "bg-gain" : "bg-line",
                  )}
                  aria-hidden="true"
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepCard({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <Card className="animate-rise">
      <div className="border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-sans text-base font-semibold tracking-normal text-ink">
          {title}
        </h2>
        {description ? (
          <p className="mt-0.5 text-[13px] text-muted">{description}</p>
        ) : null}
      </div>
      <div className="p-5 sm:p-6">{children}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6">
        {footer}
      </div>
    </Card>
  );
}

export default function NewWithdrawalPage() {
  const t = useTranslations("member.withdrawals");
  const locale = useLocale();
  const router = useRouter();
  const errorText = useErrorText();
  const feeText = useFeeText();
  const account = useAccount();
  const methods = useApi<Methods>("/withdrawals/methods");
  const wallet = useApi<WalletSummary>("/wallet");
  const [step, setStep] = useState(0);
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  // Le devis est rattaché à la saisie qui l'a produit : pendant la pause de saisie, l'ancien n'est plus montré.
  const [quote, setQuote] = useState<{ key: string; result: Quote } | null>(
    null,
  );
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  // Clé gardée tant que la demande n'a pas abouti : un double envoi ou une
  // nouvelle tentative après une coupure réseau ne crée pas un second retrait (CDC 10.4).
  const [clientKey, setClientKey] = useState(newKey);
  // Instant figé à l'ouverture : le rendu reste pur, et un moyen qui devient utilisable
  // pendant la saisie le sera au prochain chargement de la page.
  const [now] = useState(() => Date.now());

  const list = methods.data ?? [];
  const chosen =
    methodId ||
    list.find((method) => method.isPrimary)?.id ||
    list[0]?.id ||
    "";
  const method = list.find((item) => item.id === chosen);
  const valid = withdrawalQuoteSchema.safeParse({
    methodId: chosen,
    amount: amount.trim(),
  }).success;
  const quoteKey = `${chosen}|${amount.trim()}`;

  // Devis recalculé après une courte pause dans la saisie, pas à chaque touche.
  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoting(true);
      api<Quote>("/withdrawals/quote", {
        body: { methodId: chosen, amount: amount.trim() },
        signal: controller.signal,
      })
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
  const quoted = Boolean(
    valid && shownQuote && !shownQuote.blockers.length && !quoting,
  );
  const ready = quoted && (!needsCode || code.trim().length >= 6);

  const submit = async () => {
    setPending(true);
    try {
      const created = await api<Withdrawal>("/withdrawals", {
        body: {
          methodId: chosen,
          amount: amount.trim(),
          clientKey,
          code: needsCode ? code.trim() : undefined,
        },
      });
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
    <NextLink
      href={`/${locale}/app/withdrawals`}
      className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {t("detail.back")}
    </NextLink>
  );
  const previous = (
    <Button
      type="button"
      variant="ghost"
      onClick={() => setStep((value) => Math.max(0, value - 1))}
    >
      <ArrowLeft />
      {t("request.previous")}
    </Button>
  );
  const next = (enabled: boolean) => (
    <Button
      type="button"
      onClick={() => setStep((value) => value + 1)}
      disabled={!enabled}
      className="ml-auto"
    >
      {t("request.next")}
      <ArrowRight />
    </Button>
  );

  if (methods.error && !methods.data) {
    return (
      <>
        <PageHeader back={back} title={t("request.title")} />
        <ErrorState error={methods.error} onRetry={methods.reload} />
      </>
    );
  }

  return (
    <>
      <PageHeader back={back} title={t("request.title")} />
      {!methods.data ? (
        <RowsSkeleton rows={4} />
      ) : !list.length ? (
        <Notice tone="info" title={t("request.noMethod")}>
          <NextLink
            href={`/${locale}/app/withdrawals/methods`}
            className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline"
          >
            <Plus className="size-4" aria-hidden="true" />
            {t("request.addMethod")}
          </NextLink>
        </Notice>
      ) : (
        <div className="max-w-3xl">
          <Stepper step={step} />

          {step === 0 ? (
            <StepCard
              title={t("request.steps.method")}
              description={t("request.methodHint")}
              footer={
                <>
                  <NextLink
                    href={`/${locale}/app/withdrawals/methods`}
                    className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted hover:text-ink"
                  >
                    <Settings2 className="size-4" aria-hidden="true" />
                    {t("request.manage")}
                  </NextLink>
                  {next(Boolean(method))}
                </>
              }
            >
              <div
                role="radiogroup"
                aria-label={t("request.steps.method")}
                className="flex flex-col gap-3"
              >
                {list.map((item) => {
                  const selected = item.id === chosen;
                  const later =
                    item.usableFrom &&
                    new Date(item.usableFrom).getTime() > now;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setMethodId(item.id)}
                      className={cn(
                        "flex items-start gap-4 rounded-md border p-4 text-left transition-colors duration-150",
                        selected
                          ? "border-accent bg-accent-soft/50"
                          : "border-line hover:border-line-strong",
                      )}
                    >
                      <span
                        className={cn(
                          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                          selected ? "border-accent" : "border-line-strong",
                        )}
                        aria-hidden="true"
                      >
                        {selected ? (
                          <span className="size-2 rounded-full bg-accent" />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">
                            {channelName(item, locale)}
                          </span>
                          {item.isPrimary ? (
                            <Badge tone="info">{t("request.primary")}</Badge>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block font-mono text-xs text-ink-2">
                          {item.destination}
                          {item.label ? ` · ${item.label}` : ""}
                        </span>
                        <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                          <span>
                            {t("request.minimum", {
                              amount: usd(item.minMicros, locale),
                            })}
                          </span>
                          <span>{feeText(item)}</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" aria-hidden="true" />
                            {t("request.etaShort", { hours: item.etaHours })}
                          </span>
                        </span>
                        {later ? (
                          <span className="mt-1 block text-xs text-highlight">
                            {t("request.notYet", {
                              date: date(item.usableFrom, locale, "day"),
                            })}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </StepCard>
          ) : null}

          {step === 1 ? (
            <StepCard
              title={t("request.steps.amount")}
              description={
                method
                  ? `${channelName(method, locale)} · ${t("request.minimum", { amount: usd(method.minMicros, locale) })} · ${feeText(method)}`
                  : undefined
              }
              footer={
                <>
                  {previous}
                  {next(quoted)}
                </>
              }
            >
              <div className="flex flex-col gap-6">
                <Field
                  label={t("request.amount")}
                  hint={
                    wallet.data
                      ? t("request.available", {
                          amount: usd(wallet.data.availableMicros, locale),
                        })
                      : undefined
                  }
                >
                  {(props) => (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        inputMode="decimal"
                        autoComplete="off"
                        autoFocus
                        placeholder="0.00"
                        value={amount}
                        onChange={(event) =>
                          setAmount(event.target.value.replace(",", "."))
                        }
                        className="tabular sm:max-w-60"
                        {...props}
                      />
                      {wallet.data && wallet.data.availableMicros !== "0" ? (
                        <Button
                          type="button"
                          variant="secondary"
                          className="shrink-0"
                          onClick={() =>
                            setAmount(toDollars(wallet.data!.availableMicros))
                          }
                        >
                          {t("request.all", {
                            amount: usd(wallet.data.availableMicros, locale),
                          })}
                        </Button>
                      ) : null}
                    </div>
                  )}
                </Field>
                <div aria-live="polite" className="min-h-16">
                  {quoting ? (
                    <p className="flex items-center gap-2 text-sm text-muted">
                      <Spinner />
                      {t("request.quote")}
                    </p>
                  ) : quoteError && valid ? (
                    <ErrorState error={quoteError} />
                  ) : shownQuote ? (
                    shownQuote.blockers.length ? (
                      <BlockerList
                        blockers={shownQuote.blockers}
                        title={t("blockersTitle")}
                      />
                    ) : (
                      <div className="animate-fade rounded-md border border-line bg-surface p-4">
                        <p className="text-[13px] text-muted">
                          {t("request.receive")}
                        </p>
                        <p className="tabular mt-1 font-display text-3xl font-bold text-ink">{`${shownQuote.payoutAmount} ${shownQuote.currency}`}</p>
                        <p className="mt-1 text-xs text-muted">
                          {t("request.fee")}{" "}
                          <Money micros={shownQuote.feeMicros} /> ·{" "}
                          {t("request.eta", { hours: shownQuote.etaHours })}
                        </p>
                      </div>
                    )
                  ) : null}
                </div>
              </div>
            </StepCard>
          ) : null}

          {step === 2 && shownQuote && method ? (
            <StepCard
              title={t("request.steps.review")}
              description={t("request.reviewHint")}
              footer={
                <>
                  {previous}
                  {next(quoted)}
                </>
              }
            >
              <div className="flex flex-col gap-6">
                <div>
                  <p className="text-[13px] text-muted">
                    {t("request.receive")}
                  </p>
                  <p className="tabular mt-1 font-display text-4xl font-bold text-ink">{`${shownQuote.payoutAmount} ${shownQuote.currency}`}</p>
                </div>
                <Details
                  rows={[
                    {
                      label: t("request.to"),
                      value: `${channelName(method, locale)} · ${method.destination}`,
                    },
                    {
                      label: t("detail.amount"),
                      value: <Money micros={shownQuote.amountMicros} />,
                    },
                    {
                      label: t("request.fee"),
                      value: <Money micros={shownQuote.feeMicros} />,
                    },
                    {
                      label: t("request.net"),
                      value: (
                        <Money
                          micros={shownQuote.netMicros}
                          className="font-medium"
                        />
                      ),
                    },
                    {
                      label: t("detail.rate"),
                      value: t("request.rate", {
                        rate: shownQuote.rate,
                        currency: shownQuote.currency,
                        source: shownQuote.rateSource,
                        date: date(shownQuote.rateDate, locale, "day"),
                      }),
                      hidden: shownQuote.currency === "USD",
                    },
                    {
                      label: t("detail.eta"),
                      value: t("request.eta", { hours: shownQuote.etaHours }),
                    },
                  ]}
                />
              </div>
            </StepCard>
          ) : null}

          {step === 3 && shownQuote && method ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (ready) void submit();
              }}
            >
              <StepCard
                title={t("request.confirmTitle")}
                description={`${usd(shownQuote.amountMicros, locale)} · ${channelName(method, locale)} · ${method.destination}`}
                footer={
                  <>
                    {previous}
                    <Button
                      type="submit"
                      size="lg"
                      pending={pending}
                      disabled={!ready}
                      className="ml-auto"
                    >
                      <Banknote />
                      {t("request.submit")}
                    </Button>
                  </>
                }
              >
                <div className="flex flex-col gap-5">
                  <p className="text-sm leading-relaxed text-ink-2">
                    {t("request.confirmBody")}
                  </p>
                  {needsCode ? (
                    <Field
                      label={t("request.code")}
                      hint={t("request.codeHint")}
                    >
                      {(props) => (
                        <Input
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          autoFocus
                          maxLength={20}
                          value={code}
                          onChange={(event) => setCode(event.target.value)}
                          className="tabular w-48"
                          {...props}
                        />
                      )}
                    </Field>
                  ) : null}
                </div>
              </StepCard>
            </form>
          ) : null}

          {/* Un devis périmé (montant changé, blocage apparu) renvoie à l'étape du montant au lieu d'un écran vide. */}
          {step >= 2 && !(shownQuote && method) ? (
            <Notice tone="warning">
              <Button type="button" variant="link" onClick={() => setStep(1)}>
                {t("request.steps.amount")}
              </Button>
            </Notice>
          ) : null}
        </div>
      )}
    </>
  );
}

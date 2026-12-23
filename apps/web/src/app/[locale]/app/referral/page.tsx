"use client";

import { Button, Card, CardHeader, Input, Notice, cn, toast } from "@taskora/ui";
import {
  Copy,
  Gift,
  UserPlus,
  ChevronRight,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/app/page";
import {
  DataTable,
  Empty,
  ErrorState,
  Money,
  RowsSkeleton,
  Status,
} from "@/components/app/data";
import type { Referral, Transactions } from "@/lib/api-types";
import { countryLabel, date, percent, usd } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useMounted } from "@/lib/client";

type Row = Referral["referrals"][number];

/** Montant décimal des réglages (« 2.00 ») affiché en dollars. */
function dollars(value: string, locale: string): string {
  return usd(String(Math.round(Number(value) * 1_000_000)), locale);
}

export default function ReferralPage() {
  const t = useTranslations("member.referral");
  const locale = useLocale();
  const mounted = useMounted();
  const referral = useApi<Referral>("/referral");
  // Les commissions sont des écritures du registre comme les autres : on lit le même journal que le portefeuille.
  const commissions = useApi<Transactions>(
    "/wallet/transactions?type=REFERRAL_BONUS&page=1&perPage=10",
  );
  const [qr, setQr] = useState<string | null>(null);
  const data = referral.data;
  // L'adresse du site n'est connue qu'une fois la page affichée dans le navigateur.
  const link =
    mounted && data
      ? `${window.location.origin}/${locale}/signup?ref=${data.code}`
      : "";

  useEffect(() => {
    if (!link) return;
    let alive = true;
    QRCode.toDataURL(link, {
      margin: 1,
      width: 360,
      errorCorrectionLevel: "M",
      color: { dark: "#0b1533", light: "#ffffff" },
    }).then(
      (url) => {
        if (alive) setQr(url);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [link]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t("copied"));
    } catch {
      // Presse-papiers refusé (contexte non sécurisé) : le lien reste sélectionnable dans le champ.
    }
  };

  if (referral.error && !data) {
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <ErrorState error={referral.error} onRetry={referral.reload} />
      </>
    );
  }
  if (!data) return <RowsSkeleton rows={6} />;
  const conditions = data.conditions;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {!data.enabled ? (
        <Notice tone="info" className="mb-8">
          {t("disabled")}
        </Notice>
      ) : null}

      {/* Le lien à partager, en tête et dans le style des autres bandeaux : c'est l'action de la page. */}
      <section
        className="dark animate-rise grid overflow-hidden rounded-xl bg-night text-ink md:grid-cols-[minmax(0,1fr)_220px]"
        style={{ backgroundImage: "radial-gradient(45% 90% at 0% 0%, color-mix(in oklab, var(--highlight) 16%, transparent), transparent 70%)" }}
      >
        <div className="flex flex-col gap-5 p-6">
          <div>
            <h2 className="font-sans text-xl font-semibold tracking-normal text-ink">
              {t("share")}
            </h2>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id="referral-link"
              aria-label={t("link")}
              readOnly
              value={link}
              onFocus={(event) => event.target.select()}
              className="font-mono text-[13px]"
            />
            <Button
              className="shrink-0"
              onClick={() => void copy()}
              disabled={!link}
            >
              <Copy />
              {t("copy")}
            </Button>
          </div>
          <div>
            <p className="text-[13px] text-muted">{t("code")}</p>
            <p className="mt-1 font-mono text-2xl font-semibold tracking-wider text-ink">
              {data.code}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-center border-t border-line p-6 md:border-l md:border-t-0">
          {qr ? (
            // Image produite dans le navigateur à partir du lien : rien à optimiser côté serveur.
            <img
              src={qr}
              alt={t("qr")}
              width={168}
              height={168}
              className="animate-fade size-[168px] rounded-md border border-line"
            />
          ) : (
            <div
              className="size-[168px] rounded-md border border-line bg-card"
              aria-hidden="true"
            />
          )}
        </div>
      </section>

      {/* Le parcours d'un filleul, de la visite à la commission : chaque étape découle de la précédente. */}
      <ol className="animate-rise stagger-1 mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
        {[
          { key: "visits", value: String(data.visits) },
          { key: "referred", value: String(data.counts.registered) },
          { key: "active", value: String(data.counts.qualified) },
          { key: "validated", value: usd(data.totalMicros, locale), gain: true },
        ].map((step, index, all) => (
          <li key={step.key} className="relative bg-card p-5">
            <p className="text-[13px] text-muted">{t(`stats.${step.key}` as "stats.visits")}</p>
            <p className={cn("tabular mt-2 font-display text-2xl font-bold tracking-tight", step.gain ? "text-gain" : "text-ink")}>{step.value}</p>
            {index < all.length - 1 ? (
              <ChevronRight className="absolute right-2 top-1/2 hidden size-4 -translate-y-1/2 text-line-strong lg:block" aria-hidden="true" />
            ) : null}
          </li>
        ))}
      </ol>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="animate-rise stagger-1">
            <CardHeader title={t("list")} />
            <div className="px-5 pb-5 pt-2">
              <DataTable<Row>
                rows={data.referrals}
                rowKey={(row) => row.id}
                empty={<Empty icon={<UserPlus />} title={t("empty")} />}
                columns={[
                  {
                    key: "name",
                    header: t("columns.name"),
                    cell: (row) => (
                      <span className="font-medium text-ink">{row.name}</span>
                    ),
                  },
                  {
                    key: "country",
                    header: t("columns.country"),
                    cell: (row) => countryLabel(row.country, locale),
                    className: "hidden md:table-cell",
                  },
                  {
                    key: "joined",
                    header: t("columns.joined"),
                    cell: (row) => date(row.createdAt, locale, "day"),
                    className: "hidden sm:table-cell",
                  },
                  {
                    key: "status",
                    header: t("columns.status"),
                    cell: (row) => (
                      <Status kind="referral" value={row.status} />
                    ),
                  },
                  {
                    key: "until",
                    header: t("columns.until"),
                    cell: (row) => date(row.expiresAt, locale, "day"),
                    className: "hidden lg:table-cell",
                  },
                  {
                    key: "earned",
                    header: t("columns.earned"),
                    align: "right",
                    cell: (row) => <Money micros={row.earnedMicros} gain />,
                  },
                ]}
              />
            </div>
          </Card>
          <Card className="animate-rise stagger-2">
            <CardHeader title={t("commissions.title")} />
            <div className="px-5 pb-5 pt-2">
              <DataTable<Transactions["items"][number]>
                rows={commissions.data?.items}
                loading={commissions.loading}
                error={commissions.error}
                onRetry={commissions.reload}
                rowKey={(row) => row.id}
                empty={<Empty icon={<Gift />} title={t("commissions.empty")} />}
                columns={[
                  {
                    key: "date",
                    header: t("commissions.date"),
                    cell: (row) => (
                      <span className="whitespace-nowrap">
                        {date(row.createdAt, locale)}
                      </span>
                    ),
                  },
                  {
                    key: "operation",
                    header: t("commissions.operation"),
                    cell: (row) => (
                      <span className="block max-w-sm truncate text-ink-2">
                        {row.description ?? row.reference}
                      </span>
                    ),
                  },
                  {
                    key: "amount",
                    header: t("commissions.amount"),
                    align: "right",
                    cell: (row) => (
                      <Money
                        micros={row.amountMicros}
                        sign
                        gain
                        className="font-semibold"
                      />
                    ),
                  },
                ]}
              />
            </div>
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <Card className="animate-rise stagger-2">
            <CardHeader title={t("how.title")} />
            <ol className="flex flex-col gap-4 p-5">
              {(["step1", "step2", "step3"] as const).map((key, index) => (
                <li
                  key={key}
                  className="flex gap-3 text-sm leading-relaxed text-ink-2"
                >
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-xs font-semibold text-ink">
                    {index + 1}
                  </span>
                  {t(`how.${key}`)}
                </li>
              ))}
            </ol>
            <p className="border-t border-line px-5 py-4 text-[13px] leading-relaxed text-muted">
              {t("how.note")}
            </p>
          </Card>
          <Card className="animate-rise stagger-3">
            <CardHeader title={t("rules")} />
            <ul className="flex flex-col gap-3 p-5 text-sm leading-relaxed text-ink-2">
              <li>
                {conditions.mode === "FIXED"
                  ? t("fixed", { amount: dollars(conditions.fixed, locale) })
                  : t("percent", {
                      percent: percent(conditions.percentBps, locale),
                      days: conditions.durationDays,
                    })}
              </li>
              <li>
                {t("qualify", {
                  amount: dollars(conditions.minEarned, locale),
                  missions: conditions.minMissions,
                })}
              </li>
              <li>
                {t("caps", {
                  max: conditions.maxReferrals,
                  cap: dollars(conditions.monthlyCap, locale),
                })}
              </li>
              <li>
                <NextLink
                  href={`/${locale}/${locale === "fr" ? "parrainage" : "referral"}`}
                  className="font-medium text-accent hover:underline"
                >
                  {t("full")}
                </NextLink>
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

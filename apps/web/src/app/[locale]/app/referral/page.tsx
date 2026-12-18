"use client";

import { Button, Input, Notice, toast } from "@taskora/ui";
import { Copy, UserPlus } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Block, Metric, Metrics, PageHeader } from "@/components/app/page";
import { DataTable, Empty, ErrorState, Money, RowsSkeleton, Status } from "@/components/app/data";
import type { Referral } from "@/lib/api-types";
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
  const [qr, setQr] = useState<string | null>(null);
  const data = referral.data;
  // L'adresse du site n'est connue qu'une fois la page affichée dans le navigateur.
  const link = mounted && data ? `${window.location.origin}/${locale}/signup?ref=${data.code}` : "";

  useEffect(() => {
    if (!link) return;
    let alive = true;
    QRCode.toDataURL(link, { margin: 1, width: 360, errorCorrectionLevel: "M", color: { dark: "#0b1533", light: "#ffffff" } }).then(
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

      <section className="animate-rise grid gap-10 border-b border-line pb-10 md:grid-cols-[minmax(0,1fr)_180px]">
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-[13px] text-muted">{t("code")}</p>
            <p className="mt-1 font-mono text-3xl font-semibold tracking-wider text-ink">{data.code}</p>
          </div>
          <div>
            <label htmlFor="referral-link" className="text-[13px] text-muted">
              {t("link")}
            </label>
            <div className="mt-1.5 flex gap-2">
              <Input id="referral-link" readOnly value={link} onFocus={(event) => event.target.select()} className="font-mono text-[13px]" />
              <Button variant="secondary" className="shrink-0" onClick={() => void copy()} disabled={!link}>
                <Copy />
                {t("copy")}
              </Button>
            </div>
          </div>
        </div>
        <div className="flex md:justify-end">
          {qr ? (
            // Image produite dans le navigateur à partir du lien : rien à optimiser côté serveur.
            <img src={qr} alt={t("qr")} width={180} height={180} className="animate-fade size-[180px] border border-line" />
          ) : (
            <div className="size-[180px] border border-line bg-surface" aria-hidden="true" />
          )}
        </div>
      </section>

      <Metrics className="mt-10">
        <Metric label={t("visits")} value={data.visits} />
        <Metric label={t("registered")} value={data.counts.registered} />
        <Metric label={t("qualified")} value={data.counts.qualified} />
        <Metric label={t("earned")} value={usd(data.totalMicros, locale)} tone="gain" />
      </Metrics>

      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Block title={t("list")}>
          <DataTable<Row>
            rows={data.referrals}
            rowKey={(row) => row.id}
            empty={<Empty icon={<UserPlus />} title={t("empty")} />}
            columns={[
              { key: "name", header: t("columns.name"), cell: (row) => <span className="text-ink">{row.name}</span> },
              { key: "country", header: t("columns.country"), cell: (row) => countryLabel(row.country, locale), className: "hidden md:table-cell" },
              { key: "joined", header: t("columns.joined"), cell: (row) => date(row.createdAt, locale, "day"), className: "hidden sm:table-cell" },
              { key: "status", header: t("columns.status"), cell: (row) => <Status kind="referral" value={row.status} /> },
              { key: "until", header: t("columns.until"), cell: (row) => date(row.expiresAt, locale, "day"), className: "hidden lg:table-cell" },
              { key: "earned", header: t("columns.earned"), align: "right", cell: (row) => <Money micros={row.earnedMicros} gain /> },
            ]}
          />
        </Block>
        <Block title={t("rules")}>
          <ul className="flex flex-col gap-3 border-t border-line pt-4 text-sm leading-relaxed text-ink-2">
            <li>{conditions.mode === "FIXED" ? t("fixed", { amount: dollars(conditions.fixed, locale) }) : t("percent", { percent: percent(conditions.percentBps, locale), days: conditions.durationDays })}</li>
            <li>{t("qualify", { amount: dollars(conditions.minEarned, locale), missions: conditions.minMissions })}</li>
            <li>{t("caps", { max: conditions.maxReferrals, cap: dollars(conditions.monthlyCap, locale) })}</li>
            <li>
              <NextLink href={`/${locale}/${locale === "fr" ? "parrainage" : "referral"}`} className="text-accent hover:underline">
                {t("full")}
              </NextLink>
            </li>
          </ul>
        </Block>
      </div>
    </>
  );
}

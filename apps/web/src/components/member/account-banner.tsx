"use client";

import { Skeleton, cn } from "@taskora/ui";
import { Check, ChevronRight } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { Account } from "@/lib/api-types";
import { date } from "@/lib/format";

/**
 * En-tête des paramètres : qui est connecté, et où en est le compte. Chaque
 * étape vient d'un fait réel (adresse confirmée, téléphone vérifié, identité,
 * double authentification) ; celles qui manquent mènent à l'écran où les
 * compléter. L'identité n'apparaît que si la vérification est proposée.
 */
export function AccountBanner({ account }: { account: Account | undefined }) {
  const t = useTranslations("member.settings.banner");
  const tLevels = useTranslations("levels");
  const locale = useLocale();
  if (!account) return <Skeleton className="mt-6 h-[148px] w-full rounded-xl" />;

  const name = [account.firstName, account.lastName].filter(Boolean).join(" ");
  const initials = (account.firstName[0] ?? "") + (account.lastName[0] ?? "") || account.email[0]?.toUpperCase();
  const steps: { key: "email" | "phone" | "identity" | "mfa"; done: boolean; href: string }[] = [
    { key: "email", done: account.emailVerified, href: "/app/settings" },
    { key: "phone", done: account.phoneVerified, href: "/app/settings/verification" },
    ...(account.identityAvailable ? [{ key: "identity" as const, done: account.verificationLevel >= 3, href: "/app/settings/verification" }] : []),
    { key: "mfa", done: account.mfaEnabled, href: "/app/settings/security" },
  ];
  const done = steps.filter((step) => step.done).length;
  const share = done / steps.length;

  return (
    <section
      className="animate-rise mt-6 overflow-hidden rounded-xl border border-line bg-card"
      style={{ backgroundImage: "radial-gradient(50% 120% at 100% 0%, color-mix(in oklab, var(--accent) 10%, transparent), transparent 70%)" }}
    >
      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-10">
        <div className="flex min-w-0 items-center gap-4">
          {account.avatarFileId ? (
            // Fichier servi par l'API, derrière la session : pas d'optimisation d'image Next.
            <img src={`/api/v1/files/${account.avatarFileId}`} alt="" width={56} height={56} className="size-14 shrink-0 rounded-full border border-line object-cover" />
          ) : (
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-night font-display text-lg font-bold text-night-ink">{initials}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-ink">{name || account.email}</p>
            <p className="truncate text-sm text-muted">{account.email}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
              <span>{t("since", { date: date(account.createdAt, locale, "day") })}</span>
              {account.progression ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-highlight">{t("level", { level: account.progression.level, name: tLevels(String(account.progression.level) as "1") })}</span>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-4 text-sm">
            <span className="font-medium text-ink">{done === steps.length ? t("complete") : t("progress", { done, total: steps.length })}</span>
            <span className="tabular text-muted">{Math.round(share * 100)} %</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label={t("progressLabel")}>
            <div className={cn("animate-fill h-full rounded-full", done === steps.length ? "bg-gain" : "bg-accent")} style={{ width: `${share * 100}%` }} />
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {steps.map((step) =>
              step.done ? (
                <li key={step.key} className="inline-flex items-center gap-1.5 rounded-full bg-gain-soft px-2.5 py-1 text-xs font-medium text-gain">
                  <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                  {t(`steps.${step.key}`)}
                </li>
              ) : (
                <li key={step.key}>
                  <NextLink href={`/${locale}${step.href}`} className="inline-flex items-center gap-1 rounded-full border border-dashed border-line-strong px-2.5 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-accent hover:text-accent">
                    {t(`steps.${step.key}`)}
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </NextLink>
                </li>
              ),
            )}
          </ul>
        </div>
      </div>
    </section>
  );
}

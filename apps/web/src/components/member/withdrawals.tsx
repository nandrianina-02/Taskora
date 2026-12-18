"use client";

import { Notice } from "@taskora/ui";
import { ShieldCheck } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { Blockers } from "@/lib/api-types";
import { date, usd } from "@/lib/format";

type Blocker = Blockers[number];

/** Nom d'un moyen de paiement dans la langue de l'écran. */
export function channelName(channel: { nameFr: string; nameEn: string } | null | undefined, locale: string): string {
  if (!channel) return "—";
  return locale === "fr" ? channel.nameFr : channel.nameEn;
}

/** Texte d'un motif de blocage, avec ses valeurs (date, montant, niveau) mises en forme. */
export function useBlockerText() {
  const t = useTranslations("member.withdrawals.blockers");
  const locale = useLocale();
  return (blocker: Blocker): string => {
    const details = (blocker.details ?? {}) as Record<string, string | number | undefined>;
    const amount = details.minimum ?? details.maximum ?? details.limit;
    const key = (t.has(blocker.code as Parameters<typeof t>[0]) ? blocker.code : "UNKNOWN") as Parameters<typeof t>[0];
    return t(key, {
      date: details.until ? date(String(details.until), locale, "long") : "",
      amount: amount !== undefined ? usd(String(amount), locale) : "",
      required: details.required ?? "",
      current: details.current ?? "",
    });
  };
}

const VERIFY = ["EMAIL_UNVERIFIED", "IDENTITY_REQUIRED", "LEVEL_REQUIRED"];

/** Ce qui empêche un retrait, dit simplement, avec le lien qui permet d'y remédier quand il existe. */
export function BlockerList({ blockers, title }: { blockers: Blocker[]; title?: string }) {
  const t = useTranslations("member.withdrawals");
  const locale = useLocale();
  const text = useBlockerText();
  if (!blockers.length) return null;
  const fixable = blockers.some((blocker) => VERIFY.includes(blocker.code));
  return (
    <Notice tone="warning" title={title}>
      <ul className="flex flex-col gap-1">
        {blockers.map((blocker) => (
          <li key={blocker.code}>{text(blocker)}</li>
        ))}
      </ul>
      {fixable ? (
        <NextLink href={`/${locale}/app/settings/verification`} className="mt-1 inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
          <ShieldCheck className="size-4" aria-hidden="true" />
          {t("fix.settings")}
        </NextLink>
      ) : null}
    </Notice>
  );
}

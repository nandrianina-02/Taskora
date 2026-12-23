"use client";

import { stagger } from "@taskora/ui";
import { ArrowRight, Banknote, CircleHelp, Compass, ShieldCheck } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";

const TOPICS = [
  { key: "mission", icon: Compass, href: "/app/history" },
  { key: "withdrawal", icon: Banknote, href: "/app/withdrawals" },
  { key: "account", icon: ShieldCheck, href: "/app/settings/security" },
  { key: "faq", icon: CircleHelp, href: "/faq" },
] as const;

/**
 * Réponses rapides : les cas les plus fréquents se règlent souvent sans
 * écrire, depuis l'écran qui porte l'information (historique, retraits,
 * sécurité, questions fréquentes). La demande reste à un clic à côté.
 */
export function QuickAnswers() {
  const t = useTranslations("member.support.quick");
  const locale = useLocale();
  return (
    <section className="animate-rise mb-10">
      <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">{t("title")}</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {TOPICS.map(({ key, icon: Icon, href }, index) => (
          <li key={key} className={`animate-rise ${stagger(index + 1)}`}>
            <NextLink href={`/${locale}${href}`} className="group flex h-full flex-col rounded-lg border border-line bg-card p-4 transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-line-strong">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Icon className="size-4 shrink-0 text-accent" aria-hidden="true" />
                {t(`${key}.title`)}
              </p>
              <p className="mt-1.5 flex-1 text-[13px] leading-relaxed text-muted">{t(`${key}.body`)}</p>
              <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-accent">
                {t(`${key}.action`)}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </span>
            </NextLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** À côté du formulaire : ce qui permet à l'équipe de répondre du premier coup. */
export function TicketTips() {
  const t = useTranslations("member.support.tips");
  return (
    <aside className="animate-rise stagger-2 self-start rounded-lg border border-line bg-surface p-5">
      <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">{t("title")}</h2>
      <ol className="mt-3 space-y-3">
        {(["reference", "when", "proof"] as const).map((key, index) => (
          <li key={key} className="flex gap-3 text-sm text-ink-2">
            <span className="tabular flex size-6 shrink-0 items-center justify-center rounded-full bg-card text-xs font-semibold text-accent ring-1 ring-line">{index + 1}</span>
            <span className="leading-relaxed">{t(key)}</span>
          </li>
        ))}
      </ol>
    </aside>
  );
}

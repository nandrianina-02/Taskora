"use client";

import { Button, Skeleton, cn, stagger } from "@taskora/ui";
import { ArrowRight, BadgeCheck, Banknote, Check, Flag, Lock, Medal, Rocket, TrendingUp, Trophy } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { CategoryArt } from "@/components/art";
import { CountUp } from "@/components/count-up";
import { Status } from "@/components/app/data";
import type { Account, Channels, MissionHistory, Overview, Series } from "@/lib/api-types";
import { usd } from "@/lib/format";
import { useBalanceSince, useLevelUp } from "@/lib/celebrate";
import { useApi } from "@/lib/hooks";

/*
 * Blocs du tableau de bord membre. Tout ce qui s'y affiche vient du
 * backend : soldes, seuil de retrait des moyens ouverts dans le pays, niveau
 * calculé sur l'expérience, missions en cours. Les réussites ne récompensent
 * que des actions réelles et ne promettent aucun gain.
 */

const pct = (value: number) => `${Math.round(Math.max(0, Math.min(value, 1)) * 100)}%`;

/** Plus petit minimum parmi les moyens de retrait ouverts pour ce membre ; null s'il n'y en a aucun. */
function withdrawalThreshold(channels: Channels | undefined): number | null {
  if (!channels?.length) return null;
  return Math.min(...channels.map((channel) => Number(channel.minMicros)));
}

/**
 * Bandeau du solde : le montant disponible domine, la progression vers le
 * prochain retrait le suit, le niveau à droite. Fond nuit et halo de marque,
 * comme le bandeau de l'accueil : on reconnaît Taskora en entrant.
 */
export function WalletHero({ overview, account, monthly }: { overview: Overview | undefined; account: Account | undefined; monthly: Series | undefined }) {
  const t = useTranslations("member.dashboard.hero");
  const locale = useLocale();
  const channels = useApi<Channels>("/withdrawals/channels");
  const wallet = overview?.wallet;
  const available = Number(wallet?.availableMicros ?? 0);
  const threshold = withdrawalThreshold(channels.data);
  const ready = threshold !== null && available >= threshold;
  const progression = account?.progression ?? null;
  const name = account?.firstName;

  return (
    <section
      className="dark animate-rise relative overflow-hidden rounded-xl bg-night text-night-ink"
      style={{ backgroundImage: "radial-gradient(45% 80% at 88% 10%, color-mix(in oklab, var(--accent) 26%, transparent), transparent 70%), radial-gradient(30% 60% at 55% 110%, color-mix(in oklab, var(--gain) 14%, transparent), transparent 70%)" }}
    >
      <div className={cn("grid gap-8 p-6 sm:p-8", progression && "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-12")}>
        <div className="min-w-0">
          <h1 className="font-sans text-lg font-semibold tracking-normal text-night-ink">{name ? t("greeting", { name }) : t("title")}</h1>
          <p className="mt-4 text-sm font-medium text-night-muted">{t("available")}</p>
          {wallet && account ? (
            <Balance account={account.id} micros={wallet.availableMicros} className="tabular mt-1 block font-display text-5xl font-bold tracking-tight text-night-ink sm:text-6xl" />
          ) : (
            <Skeleton className="mt-2 h-14 w-56 bg-night-2" />
          )}

          {/* Progression vers le prochain retrait : seulement si un moyen est ouvert, sinon on le dit simplement. */}
          <div className="mt-6 max-w-xl">
            {!wallet || channels.data === undefined ? (
              <Skeleton className="h-2 w-full bg-night-2" />
            ) : threshold === null ? (
              <p className="text-sm text-night-muted">{t("noChannel")}</p>
            ) : (
              <>
                <div className="flex items-baseline justify-between gap-4 text-sm">
                  <span className={ready ? "font-medium text-gain" : "text-night-muted"}>{ready ? t("ready") : t("toGo", { amount: usd(threshold - available, locale) })}</span>
                  <span className="tabular text-night-muted">{t("threshold", { amount: usd(threshold, locale) })}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-night-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(available / threshold, 1) * 100)} aria-label={t("progressLabel")}>
                  <div className="animate-fill h-full rounded-full bg-gain" style={{ width: pct(available / threshold) }} />
                </div>
              </>
            )}
          </div>

          <NextStep overview={overview} threshold={threshold} ready={ready} />

          {/* Chiffres personnels : une ligne sous le solde, pas une rangée de cartes identiques. */}
          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-night-2 pt-5 sm:grid-cols-4">
            {[
              { label: t("pending"), value: wallet ? usd(wallet.pendingMicros, locale) : null },
              { label: t("month"), value: monthly ? usd(monthly.totals.earnedMicros, locale) : null },
              { label: t("earned"), value: wallet ? usd(wallet.earnedMicros, locale) : null },
              { label: t("completed"), value: overview ? String(overview.missions.completed) : null },
            ].map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="truncate text-xs text-night-muted">{item.label}</dt>
                <dd className="tabular mt-1 font-display text-lg font-semibold text-night-ink">{item.value ?? <Skeleton className="h-5 w-16 bg-night-2" />}</dd>
              </div>
            ))}
          </dl>
        </div>

        {progression ? <LevelCard progression={progression} /> : null}
      </div>
    </section>
  );
}

/**
 * Solde disponible et, s'il a monté depuis la dernière visite, la hausse :
 * le seul cas où le compteur défile. Monté une fois le compte et le
 * portefeuille chargés, pour lire le solde mémorisé dans le navigateur.
 */
export function Balance({ account, micros, className }: { account: string; micros: string | number; className?: string }) {
  const t = useTranslations("member.dashboard.hero");
  const locale = useLocale();
  const { from, gained } = useBalanceSince(account, Number(micros));
  return (
    <>
      <CountUp micros={micros} locale={locale} from={from} className={className} />
      {gained > 0 ? (
        <p role="status" className="animate-fade stagger-3 mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-gain">
          <TrendingUp className="size-4" aria-hidden="true" />
          {t("gained", { amount: usd(gained, locale, { sign: true }) })}
        </p>
      ) : null}
    </>
  );
}

type HistoryItem = MissionHistory["items"][number];
type RecommendedOffer = Overview["recommended"][number];

/**
 * Mission suggérée parmi les recommandations : celle qui suffit à atteindre
 * le seuil de retrait en le moins de temps, à défaut la plus courte. Une
 * mission sans durée annoncée passe après les autres : on ne peut rien en
 * promettre.
 */
function suggest(offers: RecommendedOffer[], gap: number | null): RecommendedOffer | null {
  const minutes = (offer: RecommendedOffer) => offer.estimatedMinutes ?? Number.POSITIVE_INFINITY;
  const byDuration = [...offers].sort((a, b) => minutes(a) - minutes(b) || Number(b.rewardMicros) - Number(a.rewardMicros));
  if (gap !== null) {
    const enough = byDuration.find((offer) => !offer.variableReward && Number(offer.rewardMicros) >= gap);
    if (enough) return enough;
  }
  return byDuration[0] ?? null;
}

/**
 * Prochaine étape : une seule action, choisie selon l'état réel du compte.
 * Une mission commencée passe d'abord (on termine ce qu'on a ouvert), puis
 * le retrait s'il est possible, puis une mission suggérée avec ce qu'elle
 * apporte vers le seuil. Un bouton générique « Trouver une mission » ne dit
 * pas quoi faire ; cette carte le dit.
 */
function NextStep({ overview, threshold, ready }: { overview: Overview | undefined; threshold: number | null; ready: boolean }) {
  const t = useTranslations("member.dashboard.next");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  // Même adresse que le bloc « Missions en cours » : une seule requête pour les deux.
  const history = useApi<MissionHistory>("/offers/history?status=STARTED,SUBMITTED,PENDING&page=1&perPage=3");

  if (!overview || !history.data) return <Skeleton className="mt-6 h-[88px] w-full max-w-2xl bg-night-2" />;

  const available = Number(overview.wallet.availableMicros);
  const started: HistoryItem | undefined = history.data.items.find((item) => item.status === "STARTED");
  const label = (code: string) => {
    const key = code as Parameters<typeof tCategory>[0];
    return tCategory.has(key) ? tCategory(key) : code;
  };

  let step: { code: string | null; title: string; reason: string; reward: string | null; href: string; action: string; icon: "arrow" | "bank" };
  if (started) {
    step = {
      code: started.offer.category,
      title: started.offer.title,
      reason: t("resume", { category: label(started.offer.category) }),
      reward: usd(started.offer.rewardMicros, locale),
      href: `/${locale}/app/missions/${started.offer.id}`,
      action: t("resumeAction"),
      icon: "arrow",
    };
  } else if (ready) {
    step = { code: null, title: t("withdrawTitle"), reason: t("withdraw", { amount: usd(available, locale) }), reward: null, href: `/${locale}/app/withdrawals/new`, action: t("withdrawAction"), icon: "bank" };
  } else {
    const gap = threshold === null ? null : threshold - available;
    const offer = suggest(overview.recommended, gap);
    if (!offer) {
      step = { code: null, title: t("browseTitle"), reason: t("browse"), reward: null, href: `/${locale}/app/missions`, action: t("browseAction"), icon: "arrow" };
    } else {
      const reward = Number(offer.rewardMicros);
      const share = threshold ? Math.min(100, Math.round(((available + reward) / threshold) * 100)) : null;
      step = {
        code: offer.category,
        title: offer.title,
        reason:
          offer.variableReward || share === null
            ? t("suggested", { category: label(offer.category) })
            : share >= 100
              ? t("covers")
              : t("share", { share }),
        reward: usd(offer.rewardMicros, locale),
        href: `/${locale}/app/missions/${offer.id}`,
        action: t("start"),
        icon: "arrow",
      };
    }
  }

  return (
    <div className="animate-rise stagger-2 mt-6 max-w-2xl">
      <p className="text-xs font-medium text-night-muted">{t("label")}</p>
      <NextLink
        href={step.href}
        className="group mt-2 flex items-center gap-4 rounded-lg border border-night-2 bg-night-card/70 p-3 pr-4 transition-colors duration-(--motion-control) hover:border-accent/60 sm:p-4"
      >
        {step.code ? (
          <CategoryArt code={step.code} square className="size-12 shrink-0 rounded-md sm:size-14" />
        ) : (
          <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-gain/15 text-gain sm:size-14">
            <Banknote className="size-6" aria-hidden="true" />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-night-ink">{step.title}</span>
          <span className="mt-0.5 block text-[13px] leading-snug text-night-muted">{step.reason}</span>
          {step.reward ? <span className="tabular mt-1 block text-[13px] font-semibold text-highlight sm:hidden">{step.reward}</span> : null}
        </span>
        {step.reward ? <span className="tabular hidden shrink-0 font-display text-lg font-bold text-highlight sm:block">{step.reward}</span> : null}
        <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-accent-solid px-3 text-[13px] font-semibold text-accent-ink transition-colors group-hover:bg-accent-solid-hover">
          <span className="hidden sm:inline">{step.action}</span>
          {step.icon === "bank" ? <Banknote className="size-4" aria-hidden="true" /> : <ArrowRight className="size-4 transition-transform duration-(--motion-micro) group-hover:translate-x-0.5" aria-hidden="true" />}
          <span className="sr-only sm:hidden">{step.action}</span>
        </span>
      </NextLink>
    </div>
  );
}

/**
 * Carte du niveau. Une montée de niveau depuis la dernière visite est saluée
 * une fois : l'anneau de confirmation et une mention annoncée aux lecteurs
 * d'écran. Montée à part pour ne lire le niveau mémorisé qu'une fois les
 * données arrivées.
 */
function LevelCard({ progression }: { progression: NonNullable<Account["progression"]> }) {
  const t = useTranslations("member.dashboard.hero");
  const tLevels = useTranslations("levels");
  const up = useLevelUp(progression.level);
  return (
    <div className={cn("flex flex-col justify-center rounded-lg border border-night-2 bg-night-card/70 p-5", up && "animate-celebrate")}>
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-highlight/15 text-highlight">
          <Trophy className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs text-night-muted">{t("level", { level: progression.level })}</p>
          <p className="font-display text-xl font-bold text-night-ink">{tLevels(String(progression.level) as "1")}</p>
        </div>
        {up ? (
          <p role="status" className="animate-fade ml-auto rounded-full bg-highlight/15 px-2.5 py-1 text-xs font-medium text-highlight">
            {t("levelUp")}
          </p>
        ) : null}
      </div>
      {progression.next !== null ? (
        <>
          <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-night-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((progression.xp - progression.current) / (progression.next - progression.current)) * 100)} aria-label={t("levelProgress")}>
            <div className="animate-fill h-full rounded-full bg-highlight" style={{ width: pct((progression.xp - progression.current) / (progression.next - progression.current)) }} />
          </div>
          <p className="mt-2 text-xs text-night-muted">{t("xpToGo", { xp: progression.next - progression.xp, level: tLevels(String(progression.level + 1) as "1") })}</p>
        </>
      ) : (
        <p className="mt-4 text-sm text-night-muted">{t("maxLevel")}</p>
      )}
      <p className="mt-4 text-xs leading-relaxed text-night-muted">{t("xpHint")}</p>
      <WeekStrip />
    </div>
  );
}

/**
 * Les sept derniers jours, un repère par jour où une mission a été réalisée.
 * Pas de série à entretenir ni de pénalité : un jour sans mission reste un
 * jour normal. On montre le rythme, on ne le réclame pas.
 */
function WeekStrip() {
  const t = useTranslations("member.dashboard.week");
  const locale = useLocale();
  const stats = useApi<Series>("/users/me/stats?range=7d");
  const points = stats.data?.points ?? [];
  if (points.length !== 7) return null;
  const active = points.filter((point) => point.missions > 0).length;
  const weekday = new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", { weekday: "narrow", timeZone: "UTC" });
  const full = new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-US", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return (
    <div className="mt-5 border-t border-night-2 pt-4">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs font-medium text-night-ink">{t("title")}</p>
        <p className="tabular text-xs text-night-muted">{t("active", { count: active })}</p>
      </div>
      <ol className="mt-3 grid grid-cols-7 gap-1.5">
        {points.map((point, index) => {
          // Le jour du point est une date civile : lue en UTC, elle ne glisse pas d'un jour selon le fuseau.
          const day = new Date(`${String(point.day).slice(0, 10)}T00:00:00Z`);
          const done = point.missions > 0;
          const today = index === points.length - 1;
          return (
            <li key={String(point.day)} className="flex flex-col items-center gap-1.5">
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-full border text-[11px] transition-colors",
                  done ? "border-transparent bg-gain text-night" : "border-night-2 text-night-muted",
                  today && !done && "border-night-muted",
                )}
                title={full.format(day)}
              >
                {done ? <Check className="size-3.5" aria-hidden="true" /> : null}
                <span className="sr-only">
                  {full.format(day)} : {done ? t("done", { count: point.missions }) : t("none")}
                </span>
              </span>
              <span className={cn("text-[11px] uppercase", today ? "font-semibold text-night-ink" : "text-night-muted")} aria-hidden="true">
                {weekday.format(day)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Jours entiers entre aujourd'hui et une date, dans le fuseau du navigateur. */
function daysUntil(value: string | Date): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const target = new Date(value);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - start.getTime()) / 86_400_000);
}

/**
 * Gains à venir : récompenses validées, retenues jusqu'à une date connue. Le
 * calendrier dit quand le solde va monter, ce qui donne une raison concrète
 * de revenir sans rien inventer.
 */
export function Upcoming({ overview }: { overview: Overview | undefined }) {
  const t = useTranslations("member.dashboard.upcoming");
  const locale = useLocale();
  const tag = locale === "fr" ? "fr-FR" : "en-US";
  const dayOf = new Intl.DateTimeFormat(tag, { day: "numeric" });
  const monthOf = new Intl.DateTimeFormat(tag, { month: "short" });
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  const items = overview?.upcoming ?? [];
  return (
    <section className="animate-rise stagger-2 flex min-w-0 flex-col rounded-lg border border-line bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">{t("title")}</h2>
        {overview && Number(overview.wallet.pendingMicros) > 0 ? (
          <span className="tabular text-[13px] text-muted">{t("pending", { amount: usd(overview.wallet.pendingMicros, locale) })}</span>
        ) : null}
      </header>
      {!overview ? (
        <div className="space-y-3 p-5">
          {[0, 1].map((index) => (
            <Skeleton key={index} className="h-12 w-full" />
          ))}
        </div>
      ) : items.length ? (
        <ul className="flex-1">
          {items.map((item, index) => {
            const days = daysUntil(item.availableAt);
            return (
              <li key={item.id} className={cn("animate-fade flex items-center gap-3 border-b border-line px-5 py-3 last:border-b-0", stagger(index))}>
                <span className="flex w-11 shrink-0 flex-col items-center rounded-md border border-line py-1 leading-none" aria-hidden="true">
                  <span className="tabular font-display text-lg font-bold text-ink">{dayOf.format(new Date(item.availableAt))}</span>
                  <span className="mt-0.5 text-[10px] uppercase text-muted">{monthOf.format(new Date(item.availableAt)).replace(".", "")}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{item.title}</p>
                  <p className="text-xs text-muted">{days <= 0 ? t("soon") : t("when", { when: relative.format(days, "day") })}</p>
                </div>
                <span className="tabular shrink-0 text-sm font-semibold text-ink">{usd(item.micros, locale, { sign: true })}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="flex-1 p-5 text-sm leading-relaxed text-muted">{t("empty")}</p>
      )}
      <footer className="border-t border-line px-5 py-3">
        <NextLink href={`/${locale}/app/wallet`} className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
          {t("wallet")}
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </NextLink>
      </footer>
    </section>
  );
}

/** Étape atteinte par une mission en cours : commencée, envoyée, puis en attente de validation. */
const STEP: Record<string, number> = { STARTED: 1, SUBMITTED: 2, PENDING: 2 };

/** Missions commencées : on y revient pour terminer ou suivre la validation. */
export function InProgress() {
  const t = useTranslations("member.dashboard.inProgress");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const list = useApi<MissionHistory>("/offers/history?status=STARTED,SUBMITTED,PENDING&page=1&perPage=3");
  const items = list.data?.items ?? [];
  return (
    <section className="animate-rise stagger-1 flex min-w-0 flex-col rounded-lg border border-line bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">{t("title")}</h2>
        {list.data?.total ? (
          <NextLink href={`/${locale}/app/missions?tab=active`} className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
            {t("all", { count: list.data.total })}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </NextLink>
        ) : null}
      </header>
      {!list.data ? (
        <div className="space-y-3 p-5">
          {[0, 1].map((index) => (
            <Skeleton key={index} className="h-14 w-full" />
          ))}
        </div>
      ) : items.length ? (
        <ul>
          {items.map((item, index) => {
            const step = STEP[item.status] ?? 1;
            const category = item.offer.category as Parameters<typeof tCategory>[0];
            return (
              <li key={item.id} className={cn("animate-fade border-b border-line last:border-b-0", stagger(index))}>
                <NextLink href={`/${locale}/app/missions/${item.offer.id}`} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-surface">
                  <CategoryArt code={item.offer.category} square className="size-11 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{item.offer.title}</p>
                    <p className="truncate text-xs text-muted">{tCategory.has(category) ? tCategory(category) : item.offer.category}</p>
                    {/* Trois temps : commencée, envoyée, validée. La barre montre où en est la mission. */}
                    <div className="mt-2 flex gap-1" aria-hidden="true">
                      {[1, 2, 3].map((part) => (
                        <span key={part} className={cn("h-1 flex-1 rounded-full", part <= step ? "bg-accent" : "bg-line")} />
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular text-sm font-semibold text-highlight">{usd(item.offer.rewardMicros, locale)}</span>
                    <Status kind="attempt" value={item.status} className="h-5 px-1.5 text-[11px]" />
                  </div>
                </NextLink>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-1 flex-col items-start justify-center gap-3 p-5">
          <p className="text-sm text-muted">{t("empty")}</p>
          <Button asChild variant="secondary" size="sm">
            <NextLink href={`/${locale}/app/missions`}>
              {t("browse")}
              <ArrowRight />
            </NextLink>
          </Button>
        </div>
      )}
    </section>
  );
}

const MILESTONES = [1, 5, 10, 25, 50, 100, 250, 500, 1000];
const SEEN_KEY = "taskora-achievements";

/** Badges des réussites : chacun correspond à un fait vérifiable dans le compte. */
function achievements(overview: Overview, account: Account) {
  const completed = overview.missions.completed;
  return [
    { key: "first", icon: Rocket, done: completed >= 1 },
    { key: "ten", icon: Medal, done: completed >= 10 },
    { key: "fifty", icon: Trophy, done: completed >= 50 },
    { key: "withdrawal", icon: Banknote, done: Number(overview.wallet.withdrawnMicros) > 0 },
    { key: "verified", icon: BadgeCheck, done: account.verificationLevel >= 2 },
  ] as const;
}

/**
 * Objectif et réussites. Un badge obtenu depuis la dernière visite est salué
 * une fois (un anneau vert qui s'éteint), puis retenu dans le navigateur.
 */
export function Goals({ overview, account }: { overview: Overview; account: Account }) {
  const t = useTranslations("member.dashboard.goals");
  const completed = overview.missions.completed;
  const next = MILESTONES.find((value) => value > completed) ?? null;
  const previous = [...MILESTONES].reverse().find((value) => value <= completed) ?? 0;
  const badges = achievements(overview, account);
  // Lu une seule fois, au montage : ce bloc ne s'affiche qu'une fois les données chargées, dans le navigateur.
  const [seen] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const unlocked: string[] = badges.filter((badge) => badge.done).map((badge) => badge.key);
  // Une chaîne plutôt que le tableau, recalculé à chaque rendu : l'effet ne tourne que si la liste change.
  const unlockedKey = unlocked.join(",");
  useEffect(() => {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(unlockedKey ? unlockedKey.split(",") : []));
    } catch {
      // Stockage indisponible (navigation privée) : la célébration se rejouera, sans gravité.
    }
  }, [unlockedKey]);

  return (
    <section className="animate-rise stagger-3 flex min-w-0 flex-col rounded-lg border border-line bg-card">
      <header className="border-b border-line px-5 py-4">
        <h2 className="font-sans text-[15px] font-semibold tracking-normal text-ink">{t("title")}</h2>
      </header>
      <div className="p-5">
        {next !== null ? (
          <div>
            <p className="flex items-center gap-2 text-sm font-medium text-ink">
              <Flag className="size-4 text-accent" aria-hidden="true" />
              {t("next", { count: next })}
            </p>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={next} aria-valuenow={completed} aria-label={t("next", { count: next })}>
              <div className="animate-fill h-full rounded-full bg-accent" style={{ width: pct((completed - previous) / (next - previous)) }} />
            </div>
            <p className="tabular mt-1.5 text-xs text-muted">{t("progress", { done: completed, total: next })}</p>
          </div>
        ) : null}

        <ul className="mt-6 grid grid-cols-5 gap-2">
          {badges.map(({ key, icon: Icon, done }) => {
            const fresh = done && !seen.includes(key);
            return (
              <li key={key} className="flex flex-col items-center gap-1.5 text-center">
                <span
                  title={t(`badges.${key}.hint`)}
                  className={cn(
                    "flex size-11 items-center justify-center rounded-full border",
                    done ? "border-transparent bg-gain-soft text-gain" : "border-dashed border-line-strong text-muted",
                    fresh && "animate-celebrate",
                  )}
                >
                  {done ? <Icon className="size-5" aria-hidden="true" /> : <Lock className="size-4" aria-hidden="true" />}
                </span>
                <span className={cn("text-[11px] leading-tight", done ? "font-medium text-ink" : "text-muted")}>{t(`badges.${key}.title`)}</span>
                <span className="sr-only">{done ? t("unlocked") : t(`badges.${key}.hint`)}</span>
              </li>
            );
          })}
        </ul>
        {unlocked.length === badges.length ? (
          <p className="mt-4 flex items-center gap-1.5 text-xs font-medium text-gain">
            <Check className="size-3.5" aria-hidden="true" />
            {t("all")}
          </p>
        ) : null}
      </div>
    </section>
  );
}

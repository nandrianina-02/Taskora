"use client";

import { Button, Card, Input, Notice, Select, cn, stagger } from "@taskora/ui";
import {
  ArrowRight,
  Clock,
  Compass,
  ExternalLink,
  Hourglass,
  Search,
  X,
} from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader, TabNav } from "@/components/app/page";
import { Empty, ErrorState, Pagination, Status } from "@/components/app/data";
import { launchInNewTab } from "@/components/member/launch";
import { MissionsEmpty } from "@/components/missions-empty";
import { OfferRails } from "@/components/member/offer-rails";
import {
  OfferCard,
  OfferGrid,
  OfferGridSkeleton,
} from "@/components/member/offers";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import { api } from "@/lib/api";
import type {
  MissionHistory,
  OfferList,
  PersonalOffers,
  PersonalStart,
} from "@/lib/api-types";
import { date, usd } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";

const CATEGORIES = [
  "SURVEY",
  "APP_GAME",
  "SPONSORED",
  "VISIT",
  "VIDEO",
  "MICROTASK",
] as const;
const SORTS = ["recommended", "recent", "reward", "duration"] as const;
const DEVICES = ["android", "ios", "desktop"] as const;
const DURATIONS = [5, 10, 15, 30, 60] as const;
const REWARDS = ["0.50", "1.00", "2.00", "5.00"] as const;
const FILTER_KEYS = [
  "q",
  "category",
  "device",
  "maxMinutes",
  "minReward",
  "sort",
];
const ACTIVE_STATUSES = "STARTED,SUBMITTED,PENDING";

/**
 * Catégories en puces au-dessus de la grille : c'est le filtre qu'on change
 * le plus, il se voit et se touche sans ouvrir de liste.
 */
function CategoryChips({ available }: { available?: string[] }) {
  const t = useTranslations("member.missions.filters");
  const tCategory = useTranslations("categories");
  const { get, set } = useSearch();
  const current = get("category");
  const chips = [
    { code: "", label: t("allChips") },
    // La catégorie choisie reste affichée même vide, sinon on ne pourrait plus la désélectionner.
    ...CATEGORIES.filter(
      (code) => !available || available.includes(code) || code === current,
    ).map((code) => ({ code, label: tCategory(code) })),
  ];
  return (
    <div
      role="group"
      aria-label={t("category")}
      className="animate-rise stagger-1 -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
    >
      {chips.map((chip) => {
        const active = current === chip.code;
        return (
          <button
            key={chip.code || "all"}
            type="button"
            aria-pressed={active}
            onClick={() => set({ category: chip.code || null })}
            className={cn(
              "inline-flex h-8 shrink-0 items-center rounded-md border px-3 text-[13px] transition-colors duration-150",
              active
                ? "border-ink bg-ink font-medium text-canvas"
                : "border-line bg-card text-ink-2 hover:border-line-strong hover:text-ink",
            )}
          >
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}

function Filters({ total }: { total?: number }) {
  const t = useTranslations("member.missions");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const { get, set, params } = useSearch();
  const [q, setQ] = useState(get("q"));
  const filtered = FILTER_KEYS.some((key) => params.has(key));
  return (
    <div className="animate-rise stagger-2 mb-6 flex flex-col gap-3">
      <div className="flex flex-col gap-3 xl:flex-row">
        <form
          role="search"
          className="relative flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            set({ q: q.trim() });
          }}
        >
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t("search")}
            aria-label={t("search")}
            className="pl-9"
            maxLength={120}
          />
        </form>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:flex">
          <Select
            aria-label={t("filters.minReward")}
            value={get("minReward")}
            onChange={(event) => set({ minReward: event.target.value })}
            className="xl:w-52"
          >
            <option value="">{t("filters.anyReward")}</option>
            {REWARDS.map((amount) => (
              <option key={amount} value={amount}>
                {t("filters.rewardFrom", {
                  amount: usd(Math.round(Number(amount) * 1_000_000), locale),
                })}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("filters.maxMinutes")}
            value={get("maxMinutes")}
            onChange={(event) => set({ maxMinutes: event.target.value })}
            className="xl:w-40"
          >
            <option value="">{t("filters.anyDuration")}</option>
            {DURATIONS.map((minutes) => (
              <option key={minutes} value={minutes}>
                {t("minutes", { count: minutes })}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("filters.device")}
            value={get("device")}
            onChange={(event) => set({ device: event.target.value })}
            className="xl:w-48"
          >
            <option value="">{t("filters.anyDevice")}</option>
            {DEVICES.map((device) => (
              <option key={device} value={device}>
                {t(`devices.${device}`)}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t("filters.sort")}
            value={get("sort", "recommended")}
            onChange={(event) =>
              set({
                sort:
                  event.target.value === "recommended"
                    ? null
                    : event.target.value,
              })
            }
            className="xl:w-44"
          >
            {SORTS.map((sort) => (
              <option key={sort} value={sort}>
                {t(`sorts.${sort}`)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <p className="text-[13px] text-muted" aria-live="polite">
          {total === undefined ? "" : t("results", { count: total })}
        </p>
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ("");
              set({
                q: null,
                category: null,
                device: null,
                maxMinutes: null,
                minReward: null,
                sort: null,
              });
            }}
          >
            <X />
            {tCommon("reset")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Catalog() {
  const t = useTranslations("member.missions");
  const locale = useLocale();
  const { params, page, set } = useSearch();
  const filtered = ["q", "category", "device", "maxMinutes", "minReward"].some(
    (key) => params.has(key),
  );
  const offers = useApi<OfferList>(
    `/offers${apiQuery(params, FILTER_KEYS, { page, perPage: 18 })}`,
    { keep: true },
  );
  const data = offers.data;
  // Les rangées n'ont de sens que sur le catalogue brut : dès qu'on filtre,
  // trie ou feuillette, on cherche dans la liste et elles la repousseraient.
  const browsing = !filtered && !params.has("sort") && page === 1 && (data?.total ?? 0) > 6;
  return (
    <>
      {browsing ? <OfferRails onApply={(changes) => set(changes)} /> : null}
      {browsing ? <h2 className="mb-3 text-lg font-semibold tracking-tight text-ink">{t("rails.catalog")}</h2> : null}
      <CategoryChips available={data?.categories} />
      <Filters total={data?.total} />
      {data && !data.countryOpen ? (
        <Notice tone="info" className="mb-6">
          {t("countryClosed")}
        </Notice>
      ) : null}
      {offers.error && !data ? (
        <ErrorState error={offers.error} onRetry={offers.reload} />
      ) : !data ? (
        <OfferGridSkeleton />
      ) : data.items.length ? (
        <div
          className={cn(
            "transition-opacity duration-200",
            offers.stale && "opacity-50",
          )}
        >
          <OfferGrid offers={data.items} />
          <Pagination
            page={data.page}
            perPage={data.perPage}
            total={data.total}
            count={false}
            onPage={(next) => set({ page: next }, { keepPage: true })}
          />
        </div>
      ) : data.countryOpen ? (
        filtered ? (
          <Empty icon={<Compass />} title={t("empty")} />
        ) : (
          <MissionsEmpty
            title={t("emptyAll")}
            body={t("emptyAllBody")}
            action={
              <Button asChild variant="secondary" size="sm">
                <NextLink href={`/${locale}/app/settings/notifications`}>
                  {t("emptyNotify")}
                  <ArrowRight />
                </NextLink>
              </Button>
            }
          />
        )
      ) : null}
    </>
  );
}

/** Missions commencées, envoyées ou en attente de validation : on y revient pour terminer ou suivre. */
function InProgress() {
  const t = useTranslations("member.missions");
  const locale = useLocale();
  const { page, set } = useSearch();
  const list = useApi<MissionHistory>(
    `/offers/history?status=${ACTIVE_STATUSES}&page=${page}&perPage=18`,
    { keep: true },
  );
  const data = list.data;
  if (list.error && !data)
    return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!data) return <OfferGridSkeleton count={3} />;
  if (!data.items.length) {
    return (
      <Empty
        icon={<Hourglass />}
        title={t("active.empty")}
        action={
          <Button asChild variant="secondary" size="sm">
            <NextLink href={`/${locale}/app/missions`}>
              {t("active.browse")}
              <ArrowRight />
            </NextLink>
          </Button>
        }
      />
    );
  }
  return (
    <>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.items.map((item, index) => (
          <li
            key={item.id}
            className={cn("animate-rise flex flex-col gap-2", stagger(index))}
          >
            <div className="flex items-center justify-between gap-2 px-1 text-xs text-muted">
              <span>
                {t("active.since", { date: date(item.startedAt, locale) })}
              </span>
              <Status
                kind="attempt"
                value={item.status}
                className="h-5 px-1.5 text-[11px]"
              />
            </div>
            <OfferCard offer={item.offer} className="flex-1" />
          </li>
        ))}
      </ul>
      <Pagination
        page={data.page}
        perPage={data.perPage}
        total={data.total}
        onPage={(next) => set({ page: next }, { keepPage: true })}
      />
    </>
  );
}

function Personal() {
  const t = useTranslations("member.missions");
  const tMission = useTranslations("member.mission");
  const tCategory = useTranslations("categories");
  const locale = useLocale();
  const offers = useApi<PersonalOffers>("/offers/personal");
  const { run } = useAction();
  const [busy, setBusy] = useState<string | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const data = offers.data;

  const start = async (partner: string, externalId: string) => {
    setBusy(`${partner}:${externalId}`);
    setFallback(null);
    try {
      const result = await launchInNewTab(() =>
        run(
          () =>
            api<PersonalStart>("/offers/personal/start", {
              body: { partner, externalId },
            }),
          { refresh: "/offers/history" },
        ),
      );
      if (result && !result.opened && result.url) setFallback(result.url);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <p className="animate-rise stagger-1 mb-6 max-w-2xl text-sm text-muted">
        {t("personal.description")}
      </p>
      {fallback ? (
        <Notice tone="info" className="mb-6">
          {tMission("popup")}{" "}
          <a
            href={fallback}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-accent underline"
          >
            {tMission("openLink")}
          </a>
        </Notice>
      ) : null}
      {data?.unavailable.length ? (
        <Notice tone="warning" className="mb-6">
          {t("personal.unavailable", { partners: data.unavailable.join(", ") })}
        </Notice>
      ) : null}
      {offers.error && !data ? (
        <ErrorState error={offers.error} onRetry={offers.reload} />
      ) : !data ? (
        <OfferGridSkeleton count={3} />
      ) : data.items.length ? (
        <Card className="overflow-hidden">
          <ul>
            {data.items.map((offer, index) => {
              const Icon =
                CATEGORY_ICONS[offer.category] ?? CATEGORY_ICONS.SURVEY;
              const key = `${offer.partner.slug}:${offer.externalId}`;
              return (
                <li
                  key={key}
                  className={cn(
                    "animate-rise flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-4 py-4 last:border-b-0 sm:flex-nowrap sm:px-5",
                    stagger(index),
                  )}
                >
                  <Icon
                    className="size-5 shrink-0 text-ink-2"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium text-ink">
                      {offer.title}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
                      <span>{tCategory(offer.category)}</span>
                      <span>{t("by", { partner: offer.partner.name })}</span>
                      {offer.estimatedMinutes ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="size-3.5" aria-hidden="true" />
                          {t("minutes", { count: offer.estimatedMinutes })}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <p className="tabular shrink-0 text-[15px] font-bold text-highlight">
                    {usd(offer.rewardMicros, locale)}
                  </p>
                  <Button
                    size="sm"
                    pending={busy === key}
                    disabled={busy !== null && busy !== key}
                    onClick={() =>
                      void start(offer.partner.slug, offer.externalId)
                    }
                  >
                    <ExternalLink />
                    {t("personal.start")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : (
        <Empty icon={<Compass />} title={t("personal.empty")} />
      )}
    </>
  );
}

export default function MissionsPage() {
  const t = useTranslations("member.missions");
  const { get } = useSearch();
  const tab =
    get("tab") === "personal"
      ? "personal"
      : get("tab") === "active"
        ? "active"
        : "all";
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <TabNav
        label={t("title")}
        className="mb-6"
        tabs={[
          {
            href: "/app/missions",
            label: t("tabs.available"),
            active: tab === "all",
          },
          {
            href: "/app/missions?tab=active",
            label: t("tabs.active"),
            active: tab === "active",
          },
          {
            href: "/app/missions?tab=personal",
            label: t("tabs.personal"),
            active: tab === "personal",
          },
        ]}
      />
      {tab === "personal" ? (
        <Personal />
      ) : tab === "active" ? (
        <InProgress />
      ) : (
        <Catalog />
      )}
    </>
  );
}

"use client";

import { Button, Input, Notice, Select, cn, stagger } from "@taskora/ui";
import { Clock, Compass, ExternalLink, Search, X } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { Empty, ErrorState, Pagination, RowsSkeleton } from "@/components/app/data";
import { launchInNewTab } from "@/components/member/launch";
import { OfferRows } from "@/components/member/offers";
import { CATEGORY_ICONS } from "@/components/site/blocks";
import { api } from "@/lib/api";
import type { OfferList, PersonalOffers, PersonalStart } from "@/lib/api-types";
import { usd } from "@/lib/format";
import { useAction, useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";

const CATEGORIES = ["SURVEY", "APP_GAME", "SPONSORED", "VISIT", "VIDEO", "MICROTASK"] as const;
const SORTS = ["recommended", "recent", "reward", "duration"] as const;
const DEVICES = ["android", "ios", "desktop"] as const;
const DURATIONS = [5, 10, 15, 30, 60] as const;

function Filters() {
  const t = useTranslations("member.missions");
  const tCategory = useTranslations("categories");
  const tCommon = useTranslations("common");
  const { get, set, params } = useSearch();
  const [q, setQ] = useState(get("q"));
  const filtered = ["q", "category", "device", "maxMinutes", "sort"].some((key) => params.has(key));
  return (
    <div className="animate-rise stagger-1 mb-6 flex flex-col gap-3 lg:flex-row lg:items-end">
      <form
        role="search"
        className="relative flex-1"
        onSubmit={(event) => {
          event.preventDefault();
          set({ q: q.trim() });
        }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <Input value={q} onChange={(event) => setQ(event.target.value)} placeholder={t("search")} aria-label={t("search")} className="pl-9" maxLength={120} />
      </form>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:flex">
        <Select aria-label={t("filters.category")} value={get("category")} onChange={(event) => set({ category: event.target.value })} className="lg:w-48">
          <option value="">{t("filters.allCategories")}</option>
          {CATEGORIES.map((code) => (
            <option key={code} value={code}>
              {tCategory(code)}
            </option>
          ))}
        </Select>
        <Select aria-label={t("filters.device")} value={get("device")} onChange={(event) => set({ device: event.target.value })} className="lg:w-40">
          <option value="">{t("filters.anyDevice")}</option>
          {DEVICES.map((device) => (
            <option key={device} value={device}>
              {t(`devices.${device}`)}
            </option>
          ))}
        </Select>
        <Select aria-label={t("filters.maxMinutes")} value={get("maxMinutes")} onChange={(event) => set({ maxMinutes: event.target.value })} className="lg:w-36">
          <option value="">{t("filters.anyDuration")}</option>
          {DURATIONS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {t("minutes", { count: minutes })}
            </option>
          ))}
        </Select>
        <Select aria-label={t("filters.sort")} value={get("sort", "recommended")} onChange={(event) => set({ sort: event.target.value === "recommended" ? null : event.target.value })} className="lg:w-40">
          {SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(`sorts.${sort}`)}
            </option>
          ))}
        </Select>
      </div>
      {filtered ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start lg:self-auto"
          onClick={() => {
            setQ("");
            set({ q: null, category: null, device: null, maxMinutes: null, sort: null });
          }}
        >
          <X />
          {tCommon("reset")}
        </Button>
      ) : null}
    </div>
  );
}

function Catalog() {
  const t = useTranslations("member.missions");
  const { params, page, set } = useSearch();
  const filtered = ["q", "category", "device", "maxMinutes"].some((key) => params.has(key));
  const offers = useApi<OfferList>(`/offers${apiQuery(params, ["q", "category", "device", "maxMinutes", "sort"], { page, perPage: 20 })}`, { keep: true });
  const data = offers.data;
  return (
    <>
      <Filters />
      {data && !data.countryOpen ? (
        <Notice tone="info" className="mb-6">
          {t("countryClosed")}
        </Notice>
      ) : null}
      {offers.error && !data ? (
        <ErrorState error={offers.error} onRetry={offers.reload} />
      ) : !data ? (
        <RowsSkeleton rows={6} />
      ) : data.items.length ? (
        <div className={cn("transition-opacity", offers.stale && "opacity-50")}>
          <OfferRows offers={data.items} />
          <Pagination page={data.page} perPage={data.perPage} total={data.total} onPage={(next) => set({ page: next }, { keepPage: true })} />
        </div>
      ) : data.countryOpen ? (
        <Empty icon={<Compass />} title={filtered ? t("empty") : t("emptyAll")} />
      ) : null}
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
      const result = await launchInNewTab(() => run(() => api<PersonalStart>("/offers/personal/start", { body: { partner, externalId } }), { refresh: "/offers/history" }));
      if (result && !result.opened && result.url) setFallback(result.url);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <p className="animate-rise stagger-1 mb-6 max-w-2xl text-sm text-muted">{t("personal.description")}</p>
      {fallback ? (
        <Notice tone="info" className="mb-6">
          {tMission("popup")}{" "}
          <a href={fallback} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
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
        <RowsSkeleton rows={6} />
      ) : data.items.length ? (
        <ul className="border-t border-line">
          {data.items.map((offer, index) => {
            const Icon = CATEGORY_ICONS[offer.category] ?? CATEGORY_ICONS.SURVEY;
            const key = `${offer.partner.slug}:${offer.externalId}`;
            return (
              <li key={key} className={cn("animate-rise flex items-center gap-4 border-b border-line py-4 sm:px-2", stagger(index))}>
                <Icon className="size-5 shrink-0 text-ink-2" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-medium text-ink">{offer.title}</p>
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
                <p className="tabular shrink-0 text-[15px] font-semibold text-gain">{usd(offer.rewardMicros, locale)}</p>
                <Button size="sm" variant="secondary" pending={busy === key} disabled={busy !== null && busy !== key} onClick={() => void start(offer.partner.slug, offer.externalId)}>
                  <ExternalLink />
                  {t("personal.start")}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty icon={<Compass />} title={t("personal.empty")} />
      )}
    </>
  );
}

export default function MissionsPage() {
  const t = useTranslations("member.missions");
  const { get } = useSearch();
  const tab = get("tab") === "personal" ? "personal" : "all";
  const locale = useLocale();
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <nav aria-label={t("title")} className="animate-rise mb-6 flex gap-6 border-b border-line">
        {(["all", "personal"] as const).map((value) => {
          const href = value === "all" ? `/${locale}/app/missions` : `/${locale}/app/missions?tab=personal`;
          return (
            <NextLink
              key={value}
              href={href}
              scroll={false}
              aria-current={tab === value ? "page" : undefined}
              className={cn("-mb-px border-b-2 pb-3 text-sm", tab === value ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink")}
            >
              {t(`tabs.${value}`)}
            </NextLink>
          );
        })}
      </nav>
      {tab === "personal" ? <Personal /> : <Catalog />}
    </>
  );
}

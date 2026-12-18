"use client";

import { Select, cn, stagger } from "@taskora/ui";
import { History, LifeBuoy, Scale } from "lucide-react";
import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/app/page";
import { Empty, ErrorState, Money, Pagination, RowsSkeleton, Status } from "@/components/app/data";
import type { MissionHistory } from "@/lib/api-types";
import { date } from "@/lib/format";
import { useNow } from "@/lib/client";
import { useApi } from "@/lib/hooks";
import { apiQuery, useSearch } from "@/lib/search";

const STATUSES = ["STARTED", "SUBMITTED", "PENDING", "COMPLETED", "REJECTED", "CANCELLED", "DISPUTED", "EXPIRED"] as const;
// Une conversion refusée ou reprise se conteste ; une mission restée sans suite se signale au support (CDC 12.8, 15).
const CONTESTABLE = ["REJECTED", "REVERSED"];
const STALE_AFTER = 24 * 3600 * 1000;

export default function HistoryPage() {
  const t = useTranslations("member.history");
  const tStatus = useTranslations("status.attempt");
  const locale = useLocale();
  const { params, page, get, set } = useSearch();
  const history = useApi<MissionHistory>(`/offers/history${apiQuery(params, ["status"], { page, perPage: 20 })}`, { keep: true });
  const data = history.data;
  const now = useNow();

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Select aria-label={t("status")} value={get("status")} onChange={(event) => set({ status: event.target.value })} className="w-52">
            <option value="">{t("allStatuses")}</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {tStatus.has(status) ? tStatus(status) : status}
              </option>
            ))}
          </Select>
        }
      />
      {history.error && !data ? (
        <ErrorState error={history.error} onRetry={history.reload} />
      ) : !data ? (
        <RowsSkeleton rows={6} />
      ) : !data.items.length ? (
        <Empty icon={<History />} title={t("empty")} />
      ) : (
        <div className={cn("transition-opacity", history.stale && "opacity-50")}>
          <ul className="border-t border-line">
            {data.items.map((item, index) => {
              const quiet = now > 0 && item.status === "STARTED" && !item.conversions.length && now - new Date(item.startedAt).getTime() > STALE_AFTER;
              return (
                <li key={item.id} className={cn("animate-rise border-b border-line py-5", stagger(index))}>
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1">
                      <NextLink href={`/${locale}/app/missions/${item.offer.id}`} className="text-[15px] font-medium text-ink hover:text-accent">
                        {item.offer.title}
                      </NextLink>
                      <p className="mt-0.5 text-[13px] text-muted">
                        {item.offer.partner.name} · {t("started")} {date(item.startedAt, locale)}
                      </p>
                    </div>
                    <Status kind="attempt" value={item.status} />
                  </div>

                  {item.submission?.rejectionReason ? <p className="mt-2 text-sm text-danger">{t("reason", { reason: item.submission.rejectionReason })}</p> : null}

                  {item.conversions.length ? (
                    <ul className="mt-3 flex flex-col gap-2 border-l-2 border-line pl-4">
                      {item.conversions.map((conversion) => (
                        <li key={conversion.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                          <span className="font-mono text-xs text-muted">{conversion.reference}</span>
                          {conversion.goalName ? <span className="text-ink-2">{conversion.goalName}</span> : null}
                          <Status kind="reward" value={conversion.rewardStatus ?? conversion.status} />
                          {conversion.availableAt && conversion.rewardStatus === "PENDING" ? <span className="text-xs text-muted">{t("availableOn", { date: date(conversion.availableAt, locale, "day") })}</span> : null}
                          <span className="ml-auto">
                            <Money micros={conversion.rewardMicros} gain={conversion.rewardStatus === "AVAILABLE"} className="font-medium" />
                          </span>
                          {CONTESTABLE.includes(conversion.status) && !conversion.contested ? (
                            <NextLink href={`/${locale}/app/disputes?subject=CONVERSION&conversionId=${conversion.id}`} className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline">
                              <Scale className="size-3.5" aria-hidden="true" />
                              {t("dispute")}
                            </NextLink>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  {quiet ? (
                    <NextLink href={`/${locale}/app/support/new?category=MISSION_NOT_CREDITED&subject=${encodeURIComponent(item.offer.title)}`} className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-accent hover:underline">
                      <LifeBuoy className="size-3.5" aria-hidden="true" />
                      {t("ticket")}
                    </NextLink>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <Pagination page={data.page} perPage={data.perPage} total={data.total} onPage={(next) => set({ page: next }, { keepPage: true })} />
        </div>
      )}
    </>
  );
}

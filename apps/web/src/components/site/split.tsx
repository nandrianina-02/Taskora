import { getTranslations } from "next-intl/server";
import { usd } from "@/lib/format";

/**
 * « Où va chaque dollar » : la répartition réelle tirée des réglages publics
 * (CDC 8), pas un exemple figé. La marge est ce qui reste après la part du
 * membre et la réserve.
 */
export async function DollarSplit({ userBps, reserveBps, locale }: { userBps: number; reserveBps: number; locale: string }) {
  const t = await getTranslations("site.home.split");
  const marginBps = Math.max(0, 10_000 - userBps - reserveBps);
  const rows = [
    { key: "user", bps: userBps, color: "bg-gain", label: t("user"), hint: null },
    { key: "reserve", bps: reserveBps, color: "bg-violet", label: t("reserve"), hint: t("reserveHint") },
    { key: "margin", bps: marginBps, color: "bg-night-muted", label: t("margin"), hint: null },
  ];
  return (
    <figure className="animate-rise stagger-2 border border-night-2 p-6 sm:p-8">
      <figcaption>
        <p className="font-display text-lg font-semibold text-night-ink">{t("title")}</p>
        <p className="mt-1.5 text-sm text-night-muted">{t("lead")}</p>
      </figcaption>
      <div className="mt-6 flex h-3 w-full overflow-hidden rounded-[2px]" role="img" aria-label={rows.map((row) => `${row.label} ${usd(row.bps * 100, locale)}`).join(", ")}>
        {rows.map((row) => (
          <span key={row.key} className={`${row.color} h-full border-r-2 border-night last:border-r-0`} style={{ width: `${row.bps / 100}%` }} />
        ))}
      </div>
      <dl className="mt-6 divide-y divide-night-2">
        {rows.map((row) => (
          <div key={row.key} className="flex items-baseline justify-between gap-4 py-3">
            <dt className="flex items-baseline gap-2.5 text-sm text-night-ink">
              <span className={`${row.color} inline-block size-2 shrink-0 translate-y-[-1px] rounded-full`} aria-hidden="true" />
              <span>
                {row.label}
                {row.hint ? <span className="block text-xs text-night-muted">{row.hint}</span> : null}
              </span>
            </dt>
            <dd className="tabular font-display text-xl font-semibold text-night-ink">{usd(row.bps * 100, locale)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-night-muted">{t("note")}</p>
    </figure>
  );
}

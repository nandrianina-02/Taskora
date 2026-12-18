import { Table, TBody, TD, TH, THead, TR } from "@taskora/ui";
import { getTranslations } from "next-intl/server";
import type { PublicChannels } from "@/lib/api-types";
import { countryLabel, percent, usd } from "@/lib/format";

/** Moyens de retrait réellement ouverts : jamais un moyen non confirmé (CDC 10, 32). */
export async function ChannelTable({ channels, locale }: { channels: PublicChannels | null; locale: string }) {
  const t = await getTranslations("site.payoutsShared");
  if (!channels?.length) return <p className="max-w-prose border-l-2 border-line-strong pl-4 text-[15px] leading-relaxed text-ink-2">{t("empty")}</p>;
  return (
    <Table>
      <THead>
        <tr>
          <TH>{t("method")}</TH>
          <TH>{t("countries")}</TH>
          <TH>{t("limits")}</TH>
          <TH>{t("fee")}</TH>
          <TH className="text-right">{t("eta")}</TH>
        </tr>
      </THead>
      <TBody>
        {channels.map((channel) => {
          const fixed = BigInt(channel.feeFixedMicros);
          return (
            <TR key={channel.code}>
              <TD>
                <p className="font-medium text-ink">{locale === "fr" ? channel.nameFr : channel.nameEn}</p>
                <p className="text-xs text-muted">
                  {channel.mode === "MANUAL" ? t("manual") : t("automatic")}
                  {channel.network ? ` · ${t("network", { network: channel.network })}` : ""}
                </p>
              </TD>
              <TD className="text-ink-2">{channel.countries.length ? channel.countries.map((code) => countryLabel(code, locale)).join(", ") : t("allCountries")}</TD>
              <TD className="tabular whitespace-nowrap text-ink-2">
                {t("minimum", { amount: usd(channel.minMicros, locale) })}
                {channel.maxMicros ? <span className="block text-xs text-muted">{t("maximum", { amount: usd(channel.maxMicros, locale) })}</span> : null}
              </TD>
              <TD className="tabular whitespace-nowrap text-ink-2">{fixed === 0n && channel.feeBps === 0 ? t("feeNone") : fixed === 0n ? percent(channel.feeBps, locale) : channel.feeBps === 0 ? usd(channel.feeFixedMicros, locale) : t("feeValue", { fixed: usd(channel.feeFixedMicros, locale), percent: percent(channel.feeBps, locale) })}</TD>
              <TD className="tabular text-right text-ink-2">{t("etaValue", { hours: channel.etaHours })}</TD>
            </TR>
          );
        })}
      </TBody>
    </Table>
  );
}

"use client";

import { applyBps } from "@taskora/shared";
import { useId, useState } from "react";
import { usd } from "@/lib/format";

export type EstimatorChannel = { code: string; name: string; minMicros: string; maxMicros: string | null; feeFixedMicros: string; feeBps: number };

const STEP = 500_000n;
/** Borne haute du curseur quand aucun moyen n'a de maximum : au-delà, l'estimation n'apprend plus rien. */
const CEILING = 100_000_000n;

/**
 * Ce que l'on reçoit pour un retrait donné, moyen par moyen. Le calcul est
 * celui du serveur (frais fixes + part proportionnelle, voir
 * withdrawals/request.ts) appliqué aux barèmes publiés : le visiteur choisit
 * le montant, rien n'est inventé. Montants en dollars, avant la conversion
 * dans la devise du moyen.
 */
export function PayoutEstimator({
  channels,
  locale,
  labels,
}: {
  channels: EstimatorChannel[];
  locale: string;
  labels: { title: string; amount: string; fee: string; net: string; below: string; above: string; note: string };
}) {
  const id = useId();
  const floor = channels.reduce((min, channel) => (BigInt(channel.minMicros) < min ? BigInt(channel.minMicros) : min), BigInt(channels[0]?.minMicros ?? "0"));
  const maxima = channels.map((channel) => (channel.maxMicros ? BigInt(channel.maxMicros) : CEILING));
  const top = maxima.reduce((max, value) => (value > max ? value : max), 0n);
  const ceiling = top > CEILING ? CEILING : top;
  // Point de départ : cinq fois le plus petit minimum, de quoi voir la part proportionnelle des frais.
  const start = floor * 5n < ceiling ? floor * 5n : ceiling;
  const [amount, setAmount] = useState(start);

  return (
    <div className="mt-10 border-t border-line pt-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-ink">{labels.title}</h3>
          <label htmlFor={id} className="mt-1 block text-sm text-muted">
            {labels.amount}
          </label>
        </div>
        <output htmlFor={id} className="tabular font-display text-3xl font-bold tracking-tight text-ink" aria-live="polite">
          {usd(amount.toString(), locale)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={Number(floor)}
        max={Number(ceiling)}
        step={Number(STEP)}
        value={Number(amount)}
        onChange={(event) => setAmount(BigInt(event.target.value))}
        className="mt-4 h-2 w-full cursor-pointer accent-accent"
      />
      <ul className="mt-6 border-t border-line">
        {channels.map((channel) => {
          const min = BigInt(channel.minMicros);
          const max = channel.maxMicros ? BigInt(channel.maxMicros) : null;
          const fee = BigInt(channel.feeFixedMicros) + applyBps(amount, channel.feeBps);
          const net = amount - fee;
          const blocked = amount < min ? labels.below.replace("{amount}", usd(channel.minMicros, locale)) : max !== null && amount > max ? labels.above.replace("{amount}", usd(channel.maxMicros, locale)) : null;
          return (
            <li key={channel.code} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-line py-3.5">
              <span className="font-medium text-ink">{channel.name}</span>
              {blocked ? (
                <span className="text-sm text-muted">{blocked}</span>
              ) : (
                <span className="flex items-baseline gap-5">
                  <span className="tabular text-sm text-muted">
                    {labels.fee} {usd(fee.toString(), locale)}
                  </span>
                  <span className="tabular text-sm text-ink-2">
                    {labels.net} <span className="text-base font-semibold text-gain">{usd(net.toString(), locale)}</span>
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[13px] text-muted">{labels.note}</p>
    </div>
  );
}

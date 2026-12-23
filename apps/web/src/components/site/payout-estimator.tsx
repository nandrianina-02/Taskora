"use client";

import { applyBps } from "@taskora/shared";
import { cn } from "@taskora/ui";
import { Check } from "lucide-react";
import { useId, useState } from "react";
import { usd } from "@/lib/format";

export type EstimatorChannel = {
  code: string;
  name: string;
  /** Réseau ou précision du moyen, déjà traduit ; null s'il n'y en a pas. */
  detail: string | null;
  minMicros: string;
  maxMicros: string | null;
  feeFixedMicros: string;
  feeBps: number;
  /** Minimum et délai mis en forme côté serveur, avec leurs pluriels. */
  minLabel: string;
  etaLabel: string;
};

const STEP = 500_000n;
/** Borne haute du curseur quand le moyen n'a pas de maximum : au-delà, l'estimation n'apprend plus rien. */
const CEILING = 100_000_000n;

const clamp = (value: bigint, low: bigint, high: bigint) => (value < low ? low : value > high ? high : value);

/**
 * Guichet de retrait : la liste des moyens ouverts à gauche, le reçu du
 * moyen choisi à droite. Il remplace sur l'accueil la table des moyens
 * suivie d'un calculateur qui la répétait ligne à ligne ; la table complète
 * reste sur la page Paiements. Le calcul est celui du serveur (frais fixes
 * + part proportionnelle, voir withdrawals/request.ts) appliqué aux barèmes
 * publiés : le visiteur choisit le moyen et le montant, rien n'est inventé.
 */
export function PayoutEstimator({
  channels,
  locale,
  labels,
}: {
  channels: EstimatorChannel[];
  locale: string;
  labels: { title: string; choose: string; amount: string; requested: string; fee: string; net: string; eta: string; above: string; note: string };
}) {
  const id = useId();
  const [code, setCode] = useState(channels[0]?.code ?? "");
  const channel = channels.find((item) => item.code === code) ?? channels[0];
  const floor = BigInt(channel?.minMicros ?? "0");
  const max = channel?.maxMicros ? BigInt(channel.maxMicros) : null;
  const ceiling = max !== null && max < CEILING ? max : CEILING;
  const [wanted, setWanted] = useState(floor * 5n < ceiling ? floor * 5n : ceiling);
  if (!channel) return null;
  // Le montant voulu survit au changement de moyen : il n'est que ramené dans les bornes du nouveau.
  const amount = clamp(wanted, floor, ceiling);
  const fee = BigInt(channel.feeFixedMicros) + applyBps(amount, channel.feeBps);
  const net = amount - fee;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
      <div className="min-w-0">
        <p className="text-sm font-medium text-ink">{labels.choose}</p>
        <ul className="mt-3 border-t border-line">
          {channels.map((item) => {
            const active = item.code === channel.code;
            return (
              <li key={item.code} className="border-b border-line">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCode(item.code)}
                  className={cn(
                    "flex w-full items-center gap-4 px-3 py-3 text-left transition-colors duration-(--motion-control)",
                    active ? "bg-sunken" : "hover:bg-surface",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[15px] text-ink", active && "font-semibold")}>{item.name}</span>
                    {item.detail ? <span className="block truncate text-xs text-muted">{item.detail}</span> : null}
                  </span>
                  <span className="tabular hidden shrink-0 text-right text-[13px] text-muted sm:block">
                    {item.minLabel}
                    <span className="block text-xs">{item.etaLabel}</span>
                  </span>
                  <Check className={cn("size-4 shrink-0 text-accent transition-opacity duration-(--motion-micro)", active ? "opacity-100" : "opacity-0")} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="min-w-0 self-start rounded-lg border border-line bg-card">
        <div className="border-b border-line px-5 py-4 sm:px-6">
          <h3 className="text-[15px] font-semibold text-ink">{labels.title}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{channel.name}</p>
        </div>
        <div className="px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label htmlFor={id} className="text-sm text-muted">
              {labels.amount}
            </label>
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
            onChange={(event) => setWanted(BigInt(event.target.value))}
            className="mt-4 h-2 w-full cursor-pointer accent-accent"
          />
          <div className="tabular mt-1.5 flex justify-between text-xs text-muted">
            <span>{usd(floor.toString(), locale)}</span>
            <span>{usd(ceiling.toString(), locale)}</span>
          </div>

          <dl className="mt-6 border-t border-line text-sm">
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-3">
              <dt className="text-muted">{labels.requested}</dt>
              <dd className="tabular text-ink-2">{usd(amount.toString(), locale)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-3">
              <dt className="text-muted">{labels.fee}</dt>
              <dd className="tabular text-ink-2">{usd((-fee).toString(), locale)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-b border-line py-3">
              <dt className="text-muted">{labels.eta}</dt>
              <dd className="text-ink-2">{channel.etaLabel}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 pt-4">
              <dt className="font-medium text-ink">{labels.net}</dt>
              {/* La clé relance l'apparition à chaque nouveau résultat : l'œil suit le chiffre qui change. */}
              <dd key={`${channel.code}-${amount}`} className="animate-fade tabular font-display text-2xl font-bold text-gain">
                {usd(net.toString(), locale)}
              </dd>
            </div>
          </dl>
          {max !== null && max < CEILING ? <p className="mt-3 text-xs text-muted">{labels.above.replace("{amount}", usd(channel.maxMicros, locale))}</p> : null}
        </div>
        <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-muted sm:px-6">{labels.note}</p>
      </div>
    </div>
  );
}

import type { ReactNode } from "react";
import { cn } from "@taskora/ui";

/**
 * Illustrations maison des catégories de missions. Chaque catégorie a sa
 * couleur de la palette et sa scène (questionnaire, manette, cadeau,
 * fenêtre, grille de tâches, écran vidéo), toujours dans le même dessin :
 * formes pleines arrondies, deux tons, un seul détail vif. Les couleurs
 * passent par les jetons du thème : l'illustration suit le mode sombre.
 */
type Tone = "accent" | "highlight" | "violet" | "gain";

const TONE: Record<Tone, { fill: string; soft: string; glow: string }> = {
  accent: { fill: "fill-accent", soft: "fill-accent/15", glow: "var(--accent)" },
  highlight: { fill: "fill-highlight", soft: "fill-highlight/15", glow: "var(--highlight)" },
  violet: { fill: "fill-violet", soft: "fill-violet/15", glow: "var(--violet)" },
  gain: { fill: "fill-gain", soft: "fill-gain/15", glow: "var(--gain)" },
};

export const CATEGORY_TONE: Record<string, Tone> = {
  SURVEY: "accent",
  APP_GAME: "highlight",
  SPONSORED: "violet",
  VISIT: "accent",
  MICROTASK: "gain",
  VIDEO: "highlight",
};

/** Surfaces neutres des scènes : la carte claire et les traits gris du thème. */
const CARD = "fill-card stroke-line-strong";
const LINE = "fill-line-strong";

function Scene({ code, tone }: { code: string; tone: Tone }): ReactNode {
  const { fill, soft } = TONE[tone];
  switch (code) {
    case "SURVEY":
      return (
        <>
          <rect x="70" y="22" width="100" height="100" rx="10" className={CARD} strokeWidth="1.5" />
          <rect x="102" y="16" width="36" height="12" rx="6" className={fill} />
          {[48, 72, 96].map((y, index) => (
            <g key={y}>
              <circle cx="88" cy={y} r="6" className={index === 1 ? fill : LINE} />
              <rect x="100" y={y - 3} width={index === 1 ? 52 : 40} height="6" rx="3" className={LINE} />
            </g>
          ))}
          <circle cx="172" cy="104" r="15" className={fill} />
          <path d="M165 104l5 5 9-10" className="fill-none stroke-card" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "APP_GAME":
      return (
        <>
          <rect x="58" y="44" width="124" height="62" rx="31" className={CARD} strokeWidth="1.5" />
          <rect x="80" y="70" width="26" height="8" rx="3" className={LINE} />
          <rect x="89" y="61" width="8" height="26" rx="3" className={LINE} />
          <circle cx="150" cy="66" r="7" className={fill} />
          <circle cx="164" cy="80" r="7" className={soft} />
          <path d="M174 20l4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3-9.3-4.9-9.3 4.9 1.8-10.3-7.5-7.3 10.4-1.5z" className={fill} />
        </>
      );
    case "SPONSORED":
      return (
        <>
          <rect x="74" y="58" width="92" height="64" rx="8" className={CARD} strokeWidth="1.5" />
          <rect x="68" y="44" width="104" height="20" rx="6" className={soft} />
          <rect x="112" y="44" width="16" height="78" className={fill} />
          <path d="M120 44c-10-18-34-14-26 0M120 44c10-18 34-14 26 0" className="fill-none stroke-violet" strokeWidth="5" strokeLinecap="round" />
          <circle cx="182" cy="34" r="5" className={fill} />
          <circle cx="58" cy="102" r="4" className={soft} />
        </>
      );
    case "VISIT":
      return (
        <>
          <rect x="52" y="26" width="136" height="92" rx="9" className={CARD} strokeWidth="1.5" />
          <rect x="52" y="26" width="136" height="16" rx="8" className={soft} />
          {[64, 76, 88].map((x) => (
            <circle key={x} cx={x} cy="34" r="3" className={LINE} />
          ))}
          <rect x="66" y="54" width="60" height="7" rx="3.5" className={LINE} />
          <rect x="66" y="68" width="44" height="7" rx="3.5" className={LINE} />
          <rect x="66" y="88" width="46" height="16" rx="5" className={fill} />
          <path d="M138 70l26 10-11 4 7 13-6 3-7-13-9 8z" className={cn(fill, "stroke-card")} strokeWidth="2" strokeLinejoin="round" />
        </>
      );
    case "VIDEO":
      return (
        <>
          <rect x="54" y="28" width="132" height="80" rx="10" className={CARD} strokeWidth="1.5" />
          <circle cx="120" cy="64" r="20" className={fill} />
          <path d="M114 54l17 10-17 10z" className="fill-card" />
          <rect x="66" y="116" width="108" height="5" rx="2.5" className={LINE} />
          <rect x="66" y="116" width="62" height="5" rx="2.5" className={fill} />
        </>
      );
    default:
      // Micro-tâches : une grille de petites tâches, dont la plupart cochées.
      return (
        <>
          {[0, 1, 2].flatMap((row) =>
            [0, 1, 2].map((col) => {
              const done = row * 3 + col < 6;
              const x = 78 + col * 30;
              const y = 30 + row * 30;
              return (
                <g key={`${row}-${col}`}>
                  <rect x={x} y={y} width="24" height="24" rx="6" className={done ? fill : CARD} strokeWidth="1.5" />
                  {done ? <path d={`M${x + 7} ${y + 12}l4 4 7-8`} className="fill-none stroke-card" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /> : null}
                </g>
              );
            }),
          )}
        </>
      );
  }
}

/** Fond commun : un halo de la couleur de la catégorie, dégradé court, jamais en aplat. */
export function CategoryArt({ code, className, animated = false, square = false }: { code: string; className?: string; animated?: boolean; square?: boolean }) {
  const tone = CATEGORY_TONE[code] ?? "accent";
  return (
    <div
      aria-hidden="true"
      className={cn("relative overflow-hidden bg-surface", className)}
      style={{ backgroundImage: `radial-gradient(120% 90% at 85% 0%, color-mix(in oklab, ${TONE[tone].glow} 22%, transparent), transparent 65%)` }}
    >
      {/* En petit format carré, on recadre sur le sujet : la scène entière y serait illisible. */}
      <svg viewBox={square ? "48 4 144 132" : "0 0 240 140"} className={cn("absolute inset-0 size-full", animated && "animate-drift")} preserveAspectRatio="xMidYMid meet">
        <Scene code={code} tone={tone} />
      </svg>
    </div>
  );
}

/** État vide : une loupe sur une pile de cartes vides, aux couleurs de la marque. */
export function EmptyArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 140" aria-hidden="true" className={className}>
      <rect x="38" y="40" width="96" height="70" rx="10" className="fill-surface stroke-line-strong" strokeWidth="1.5" transform="rotate(-6 86 75)" />
      <rect x="52" y="30" width="96" height="70" rx="10" className="fill-card stroke-line-strong" strokeWidth="1.5" />
      <rect x="66" y="48" width="44" height="7" rx="3.5" className="fill-line-strong" />
      <rect x="66" y="62" width="64" height="7" rx="3.5" className="fill-line-strong" />
      <rect x="66" y="80" width="28" height="9" rx="4.5" className="fill-highlight/40" />
      <circle cx="140" cy="92" r="20" className="fill-accent/10 stroke-accent" strokeWidth="5" />
      <path d="M154 106l16 16" className="stroke-accent" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

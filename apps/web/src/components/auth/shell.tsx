import { Badge, Logo, type Tone } from "@taskora/ui";
import { Globe, Info, ScrollText, UserPlus, Wallet } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { CategoryArt } from "@/components/art";
import { Link } from "@/i18n/navigation";
import { usd } from "@/lib/format";
import { LocaleSwitch, ThemeSwitch } from "../switches";

/**
 * Écrans de compte : formulaire à gauche (52 %), présentation à droite (48 %).
 * Sous le point de rupture lg, la présentation disparaît : sur téléphone, elle
 * repousserait le formulaire sous le clavier sans rien apporter à la saisie.
 */
export async function AuthShell({ children }: { children: ReactNode }) {
  const [t, footer] = await Promise.all([getTranslations("auth.panel"), getTranslations("site.footer")]);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,52fr)_minmax(0,48fr)]">
      <div className="flex min-w-0 flex-col px-5 pb-6 pt-4 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between gap-4">
          <Link href="/" className="-m-1 rounded-sm p-1 text-ink" aria-label="Taskora">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <LocaleSwitch />
            <ThemeSwitch />
          </div>
        </header>
        {/* Aligné en haut sur téléphone : centré, le formulaire sauterait à
            l'ouverture du clavier, qui réduit la hauteur visible. */}
        <main id="contenu" className="flex flex-1 py-10 sm:items-center sm:py-14">
          <div className="mx-auto w-full max-w-[440px]">{children}</div>
        </main>
        <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted">
          <span>Taskora</span>
          <Link href="/terms" className="hover:text-ink">
            {footer("terms")}
          </Link>
          <Link href="/privacy" className="hover:text-ink">
            {footer("privacy")}
          </Link>
        </footer>
      </div>
      {/* La classe dark fige les jetons sombres dans ce panneau : c'est le
          bandeau de marque, sombre quel que soit le thème choisi, et ses
          badges, gains et filets gardent ainsi un contraste correct. */}
      <aside
        className="dark sticky top-0 hidden h-dvh flex-col self-start overflow-y-auto border-l border-line bg-night text-ink lg:flex"
        // Même halo de marque que le bandeau d'accueil : on reconnaît Taskora d'un écran à l'autre.
        style={{ backgroundImage: "radial-gradient(55% 45% at 85% 15%, color-mix(in oklab, var(--accent) 24%, transparent), transparent 72%), radial-gradient(40% 35% at 10% 95%, color-mix(in oklab, var(--highlight) 12%, transparent), transparent 72%)" }}
      >
        <div className="my-auto w-full px-12 py-10 xl:px-16">
          {/* Une phrase par ligne : coupé au hasard de la largeur, « Des
              récompenses. » se retrouvait scindé. */}
          <h2 className="animate-rise text-[2rem] font-bold leading-[1.1] tracking-tight">
            {t("title")
              .split(/(?<=\.)\s+/)
              .map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))}
          </h2>
          <p className="animate-rise stagger-1 mt-4 max-w-xl text-[15px] leading-relaxed text-muted">{t("body")}</p>
          <DemoPreview />
          <ul className="animate-rise stagger-6 mt-6">
            {ADVANTAGES.map(({ key, icon: Icon }) => (
              <li key={key} className="flex items-center gap-3 border-t border-line py-2.5 text-sm text-ink-2 last:border-b">
                <Icon className="size-4 shrink-0 text-accent" aria-hidden="true" />
                {t(`points.${key}`)}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

const ADVANTAGES = [
  { key: "1", icon: UserPlus },
  { key: "2", icon: ScrollText },
  { key: "3", icon: Globe },
] as const;

type DemoMission = { key: "survey" | "appTest" | "offer"; code: string; reward: number; status: "credited" | "review" | "open"; tone: Tone; stagger: string };

/*
 * Montants fictifs, écrits ici et nulle part ailleurs : l'aperçu illustre
 * l'espace membre, il ne lit aucune donnée. La légende « démonstration » reste
 * visible pour qu'on ne le prenne pas pour une promesse de gain.
 * Les classes stagger-n sont écrites en entier : Tailwind ne repère pas une
 * classe composée à l'exécution.
 */
const DEMO_BALANCE = 18_400_000;
const DEMO_PENDING = 3_250_000;
const DEMO_MISSIONS: DemoMission[] = [
  { key: "survey", code: "SURVEY", reward: 850_000, status: "credited", tone: "success", stagger: "stagger-3" },
  { key: "appTest", code: "APP_GAME", reward: 2_400_000, status: "review", tone: "highlight", stagger: "stagger-4" },
  { key: "offer", code: "SPONSORED", reward: 4_100_000, status: "open", tone: "neutral", stagger: "stagger-5" },
];

async function DemoPreview() {
  const [t, locale] = await Promise.all([getTranslations("auth.panel.preview"), getLocale()]);
  const share = Math.round((DEMO_BALANCE / (DEMO_BALANCE + DEMO_PENDING)) * 100);
  return (
    <figure className="animate-rise stagger-2 mt-8 overflow-hidden rounded-xl border border-line bg-card shadow-2xl shadow-black/30" aria-label={t("label")}>
      <figcaption className="flex items-center justify-between gap-4 border-b border-line px-5 py-2.5 text-[12px] text-muted">
        <span>{t("label")}</span>
        <span className="inline-flex items-center gap-1.5">
          <Info className="size-3.5" aria-hidden="true" />
          {t("demo")}
        </span>
      </figcaption>
      <div className="px-5 pb-5 pt-4">
        <p className="flex items-center gap-2 text-[13px] font-medium text-ink-2">
          <Wallet className="size-4 text-muted" aria-hidden="true" />
          {t("wallet")}
        </p>
        <div className="mt-3 flex items-end justify-between gap-4">
          <div>
            <p className="text-[12px] text-muted">{t("available")}</p>
            <p className="tabular mt-1 text-[1.75rem] font-bold leading-none tracking-tight">{usd(DEMO_BALANCE, locale)}</p>
          </div>
          <div className="text-right">
            <p className="text-[12px] text-muted">{t("pending")}</p>
            <p className="tabular mt-1 text-[15px] font-semibold text-ink-2">{usd(DEMO_PENDING, locale)}</p>
          </div>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-sunken" role="img" aria-label={t("split", { share })}>
          <div className="animate-fill h-full rounded-full bg-gain" style={{ width: `${share}%` }} />
        </div>
      </div>
      <p className="border-t border-line px-5 pb-1 pt-3.5 text-[12px] font-medium text-muted">{t("missions")}</p>
      <ul>
        {DEMO_MISSIONS.map((mission) => (
          <li key={mission.key} className={`animate-rise ${mission.stagger} flex items-center gap-3 border-t border-line px-5 py-2.5 first:border-t-0`}>
            <CategoryArt code={mission.code} square className="size-10 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{t(`${mission.key}.title`)}</p>
              <p className="truncate text-[12px] text-muted">{t(`${mission.key}.meta`)}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="tabular text-sm font-semibold text-gain">{usd(mission.reward, locale, { sign: true })}</span>
              <Badge tone={mission.tone} className="h-5 px-1.5 text-[11px]">
                {t(`status.${mission.status}`)}
              </Badge>
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

export function AuthHeading({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="animate-rise mb-8">
      <h1 className="text-[1.875rem] font-bold leading-tight tracking-tight text-ink">{title}</h1>
      {description ? <p className="mt-2 text-[15px] leading-relaxed text-muted">{description}</p> : null}
    </div>
  );
}

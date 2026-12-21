import { Logo } from "@taskora/ui";
import { Check } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { LocaleSwitch, ThemeSwitch } from "../switches";

/** Mise en page des écrans de compte : formulaire à gauche, rappel des engagements à droite. */
export async function AuthShell({ children }: { children: ReactNode }) {
  const t = await getTranslations("auth.panel");
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-ink" aria-label="Taskora">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <LocaleSwitch />
            <ThemeSwitch />
          </div>
        </div>
        <main id="contenu" className="flex flex-1 items-center py-12">
          <div className="mx-auto w-full max-w-[400px]">{children}</div>
        </main>
      </div>
      {/* Fixé à la hauteur de l'écran et centré comme le formulaire : sur un
          formulaire long (inscription), le rappel restait au pied de la colonne,
          sous la ligne de flottaison ; aligné en bas, il laissait un vide au-dessus.
          Le filet le sépare du formulaire en thème sombre. */}
      <aside className="sticky top-0 hidden h-screen flex-col justify-center self-start border-l border-night-2 bg-night p-12 text-night-ink lg:flex">
        <div className="max-w-md">
          <p className="animate-rise font-display text-3xl font-bold leading-tight tracking-tight">{t("title")}</p>
          <p className="animate-rise stagger-1 mt-4 text-[15px] leading-relaxed text-night-muted">{t("body")}</p>
          <ul className="animate-rise stagger-2 mt-8 border-t border-night-2">
            {(["1", "2", "3"] as const).map((key) => (
              <li key={key} className="flex items-center gap-3 border-b border-night-2 py-3.5 text-sm">
                <Check className="size-4 text-gain" aria-hidden="true" />
                {t(`points.${key}`)}
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

export function AuthHeading({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="animate-rise mb-8">
      <h1 className="text-[1.75rem] font-bold leading-tight text-ink">{title}</h1>
      {description ? <p className="mt-2 text-[15px] leading-relaxed text-muted">{description}</p> : null}
    </div>
  );
}

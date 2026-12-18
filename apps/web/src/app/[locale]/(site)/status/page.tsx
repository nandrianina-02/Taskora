import { Badge, type Tone } from "@taskora/ui";
import { CircleAlert, CircleCheck } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro } from "@/components/site/blocks";
import type { Locale } from "@/i18n/routing";
import type { StatusPage } from "@/lib/api-types";
import { date } from "@/lib/format";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.statusPage" });
  return pageMetadata(locale, "/status", t("title"), t("description"));
}

const TONES: Record<string, Tone> = { OPERATIONAL: "success", DEGRADED: "warning", OUTAGE: "danger", MAINTENANCE: "info" };

export default async function StatusPageView({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site.statusPage");
  // Une minute de cache seulement : la page sert justement pendant une panne.
  const status = await publicApi<StatusPage>("/status", locale, 60);
  const allGood = status?.components.every((component) => component.state === "OPERATIONAL") ?? false;
  const label = (key: string, group: "components" | "states") => {
    const full = `${group}.${key}` as Parameters<typeof t>[0];
    return t.has(full) ? t(full) : key;
  };
  return (
    <>
      <PageIntro title={t("title")} lead={status ? t("checked", { date: date(status.checkedAt, locale, "long") }) : undefined} />
      <div className="mx-auto max-w-6xl px-5 py-12 lg:px-8 lg:py-16">
        {!status ? (
          <p className="border-l-2 border-danger pl-4 text-ink-2">{t("unavailable")}</p>
        ) : (
          <>
            <p className="flex items-center gap-2.5 text-lg font-medium text-ink">
              {allGood ? <CircleCheck className="size-5 text-gain" aria-hidden="true" /> : <CircleAlert className="size-5 text-warn" aria-hidden="true" />}
              {allGood ? t("all") : t("some")}
            </p>
            <ul className="mt-8 border-t border-line">
              {status.components.map((component) => (
                <li key={component.component} className="flex items-center justify-between border-b border-line py-4">
                  <span className="text-[15px] text-ink">{label(component.component, "components")}</span>
                  <Badge tone={TONES[component.state] ?? "neutral"}>{label(component.state, "states")}</Badge>
                </li>
              ))}
            </ul>
            <h2 className="mt-14 text-xl font-bold text-ink">{t("incidents")}</h2>
            {status.incidents.length === 0 ? (
              <p className="mt-4 text-[15px] text-muted">{t("noIncident")}</p>
            ) : (
              <ol className="mt-4 border-t border-line">
                {status.incidents.map((incident) => (
                  <li key={incident.id} className="grid gap-2 border-b border-line py-5 sm:grid-cols-[200px_minmax(0,1fr)]">
                    <div className="text-sm text-muted">
                      <p>{date(incident.startedAt, locale, "long")}</p>
                      <p className="mt-1">{incident.resolvedAt ? t("resolved", { date: date(incident.resolvedAt, locale, "long") }) : <Badge tone="warning">{t("ongoing")}</Badge>}</p>
                    </div>
                    <div>
                      <p className="font-medium text-ink">
                        {locale === "fr" ? incident.titleFr : incident.titleEn}
                        <span className="ml-2 text-sm font-normal text-muted">· {label(incident.component, "components")}</span>
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{locale === "fr" ? incident.bodyFr : incident.bodyEn}</p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Locale, PublicPath } from "@/i18n/routing";
import type { LegalPage } from "@/lib/api-types";
import { date } from "@/lib/format";
import { renderMarkdown } from "@/lib/markdown";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

export const LEGAL = [
  { slug: "terms", href: "/terms" },
  { slug: "privacy", href: "/privacy" },
  { slug: "cookies", href: "/cookies" },
  { slug: "rewards-policy", href: "/rewards-policy" },
  { slug: "withdrawal-policy", href: "/withdrawal-policy" },
  { slug: "antifraud", href: "/antifraud" },
] as const satisfies readonly { slug: string; href: PublicPath }[];

type Slug = (typeof LEGAL)[number]["slug"];
const hrefOf = (slug: Slug) => LEGAL.find((item) => item.slug === slug)!.href;

export async function legalMetadata(locale: Locale, slug: Slug): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "site.legal" });
  return pageMetadata(locale, hrefOf(slug), t(`titles.${slug}`), t(`descriptions.${slug}`));
}

/** Document juridique publié, tel que versionné par l'équipe (CDC 3, 16). */
export async function LegalDocument({ locale, slug }: { locale: Locale; slug: Slug }) {
  setRequestLocale(locale);
  const t = await getTranslations("site.legal");
  const page = await publicApi<LegalPage>(`/pages/${slug}`, locale, 600);
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-5 py-14 lg:grid-cols-[minmax(0,1fr)_220px] lg:px-8 lg:py-20">
      <article>
        <h1 className="animate-rise text-[2.25rem] font-bold leading-tight text-ink sm:text-[2.75rem]">{page?.title ?? t(`titles.${slug}`)}</h1>
        {page ? (
          <>
            <p className="animate-rise stagger-1 mt-4 text-sm text-muted">
              {t("version", { version: page.version })}
              {page.publishedAt ? ` · ${t("updated", { date: date(page.publishedAt, locale, "day") })}` : ""}
            </p>
            {page.summary ? <p className="animate-rise stagger-1 mt-6 max-w-[68ch] text-[17px] leading-relaxed text-ink">{page.summary}</p> : null}
            <div className="prose-taskora animate-rise stagger-2 mt-8" dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body) }} />
          </>
        ) : (
          <p className="mt-8 border-l-2 border-line-strong pl-4 text-ink-2">{t("unavailable")}</p>
        )}
      </article>
      <aside className="lg:pt-3">
        <h2 className="font-sans text-[13px] font-semibold tracking-normal text-ink">{t("otherDocuments")}</h2>
        <ul className="mt-3 border-t border-line">
          {LEGAL.map((item) => (
            <li key={item.slug} className="border-b border-line">
              <Link href={item.href} aria-current={item.slug === slug ? "page" : undefined} className="block py-2.5 text-sm text-muted hover:text-ink aria-[current=page]:font-medium aria-[current=page]:text-ink">
                {t(`titles.${item.slug}`)}
              </Link>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

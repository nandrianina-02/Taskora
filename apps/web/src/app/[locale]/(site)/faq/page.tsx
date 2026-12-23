import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageIntro } from "@/components/site/blocks";
import { JsonLd } from "@/components/site/json-ld";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { Faq } from "@/lib/api-types";
import { pageMetadata } from "@/lib/seo";
import { publicApi } from "@/lib/server-api";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "site.faqPage" });
  return pageMetadata(locale, "/faq", t("title"), t("description"));
}

export default async function FaqPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("site");
  const faq = (await publicApi<Faq>("/faq", locale)) ?? [];
  const topics = [...new Set(faq.map((item) => item.topic))];
  const topicLabel = (topic: string) => {
    const key = `faqPage.topics.${topic}` as Parameters<typeof t>[0];
    return t.has(key) ? t(key) : topic;
  };
  return (
    <>
      {faq.length ? (
        <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })) }} />
      ) : null}
      <PageIntro
        title={t("faqPage.title")}
        lead={
          <>
            {t("faqPage.lead")}{" "}
            <Link href="/help" className="text-accent underline underline-offset-4">
              {t("helpPage.title")}
            </Link>
          </>
        }
      />
      <div className="grid site-container gap-10 py-12 lg:grid-cols-[200px_minmax(0,1fr)] lg:py-16">
        <nav className="hidden lg:block" aria-label={t("faqPage.title")}>
          <ul className="sticky top-24 flex flex-col gap-1 border-l border-line">
            {topics.map((topic) => (
              <li key={topic}>
                <a href={`#${topic}`} className="-ml-px block border-l border-transparent py-1.5 pl-4 text-sm text-muted hover:border-ink hover:text-ink">
                  {topicLabel(topic)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-col gap-12">
          {faq.length === 0 ? <p className="text-muted">{t("faqPage.empty")}</p> : null}
          {topics.map((topic) => (
            <section key={topic} id={topic} className="scroll-mt-24">
              <h2 className="text-xl font-bold text-ink">{topicLabel(topic)}</h2>
              <div className="mt-4 border-t border-line">
                {faq
                  .filter((item) => item.topic === topic)
                  .map((item) => (
                    <details key={item.id} className="group border-b border-line">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                        {item.question}
                        <span className="text-lg leading-none text-muted transition-transform duration-(--motion-disclosure) ease-(--ease-out-soft) group-open:rotate-45" aria-hidden="true">
                          +
                        </span>
                      </summary>
                      <p className="whitespace-pre-line pb-5 pr-8 text-[15px] leading-relaxed text-ink-2">{item.answer}</p>
                    </details>
                  ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

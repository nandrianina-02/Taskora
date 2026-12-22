import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { CookieNotice } from "@/components/site/cookie-notice";
import { SiteFooter } from "@/components/site/footer";
import { SiteHeader } from "@/components/site/header";

export default async function SiteLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <>
      <SkipLink label={(await getTranslations("common"))("skip")} />
      <SiteHeader />
      <main id="contenu" className="min-h-[60vh]">
        {children}
      </main>
      <SiteFooter locale={locale} />
      <CookieNotice />
    </>
  );
}

function SkipLink({ label }: { label: string }) {
  return (
    <a href="#contenu" className="sr-only z-50 bg-accent-solid px-3 py-2 text-sm text-accent-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
      {label}
    </a>
  );
}

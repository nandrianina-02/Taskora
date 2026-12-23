import "@fontsource-variable/manrope";
import "../globals.css";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { RevealOnScroll } from "@/components/site/reveal";
import { routing, type Locale } from "@/i18n/routing";
import { pick } from "@/lib/messages";
import { SITE_URL } from "@/lib/seo";
import { REVEAL_SCRIPT, THEME_SCRIPT } from "@/lib/theme-script";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: t("title"), template: "%s · Taskora" },
    description: t("description"),
    applicationName: "Taskora",
    formatDetection: { telephone: false },
    appleWebApp: { capable: true, title: "Taskora", statusBarStyle: "default" },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1027" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const messages = await getMessages();
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT + REVEAL_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        {/* Le site public et les écrans de connexion n'ont besoin que de ces textes ; l'espace membre et l'administration ajoutent les leurs. */}
        <NextIntlClientProvider messages={pick(messages, ["meta", "common", "states", "status", "categories", "categoryHints", "levels", "ledger", "ticketCategories", "errors", "validation", "cookies", "site", "auth"])}>
          <Providers>{children}</Providers>
          <RevealOnScroll />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

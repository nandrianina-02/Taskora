import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { AdminShell } from "@/components/admin/shell";
import type { Locale } from "@/i18n/routing";
import { pick } from "@/lib/messages";
import { PRIVATE } from "@/lib/seo";
import { SessionProvider } from "@/lib/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as Locale, namespace: "admin.shell" });
  // Jamais indexée : l'administration n'a rien à faire dans un moteur de recherche.
  return { ...PRIVATE, title: { default: t("title"), template: `%s · ${t("title")}` } };
}

export default async function AdminLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const messages = await getMessages();
  return (
    // Le fournisseur racine ne transmet que les textes du site public ; on y
    // ajoute ceux de l'espace membre (menu du compte), de l'administration et
    // des messages de validation des formulaires.
    <NextIntlClientProvider
      messages={pick(messages, ["meta", "common", "states", "status", "categories", "categoryHints", "levels", "ledger", "ticketCategories", "errors", "validation", "cookies", "site", "auth", "member", "admin"])}
    >
      <SessionProvider>
        <AdminShell>
          <Suspense>{children}</Suspense>
        </AdminShell>
      </SessionProvider>
    </NextIntlClientProvider>
  );
}

import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";

/** Titre d'onglet d'un écran de l'administration, tiré des traductions « admin.titles ». */
export function adminMeta(key: string) {
  return async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "admin.titles" });
    const name = key as Parameters<typeof t>[0];
    return { title: t.has(name) ? t(name) : undefined };
  };
}

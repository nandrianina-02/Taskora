import { LegalDocument, legalMetadata } from "@/components/site/legal";
import type { Locale } from "@/i18n/routing";

type Props = { params: Promise<{ locale: Locale }> };

export async function generateMetadata({ params }: Props) {
  return legalMetadata((await params).locale, "privacy");
}

export default async function Page({ params }: Props) {
  return <LegalDocument locale={(await params).locale} slug="privacy" />;
}

/**
 * Pays proposés à l'inscription, avec la devise locale. « pilot » désigne les
 * pays ouverts au premier lancement ; les autres s'activent depuis
 * l'administration, pays par pays (CDC 29, phase 7).
 */
export interface CountrySeed {
  code: string;
  fr: string;
  en: string;
  currency: string;
  pilot?: boolean;
}

export const COUNTRIES: readonly CountrySeed[] = [
  { code: "MG", fr: "Madagascar", en: "Madagascar", currency: "MGA", pilot: true },
  { code: "FR", fr: "France", en: "France", currency: "EUR", pilot: true },
  { code: "BE", fr: "Belgique", en: "Belgium", currency: "EUR", pilot: true },
  { code: "CH", fr: "Suisse", en: "Switzerland", currency: "CHF", pilot: true },
  { code: "LU", fr: "Luxembourg", en: "Luxembourg", currency: "EUR" },
  { code: "CA", fr: "Canada", en: "Canada", currency: "CAD", pilot: true },
  { code: "US", fr: "États-Unis", en: "United States", currency: "USD", pilot: true },
  { code: "GB", fr: "Royaume-Uni", en: "United Kingdom", currency: "GBP", pilot: true },
  { code: "IE", fr: "Irlande", en: "Ireland", currency: "EUR" },
  { code: "DE", fr: "Allemagne", en: "Germany", currency: "EUR" },
  { code: "ES", fr: "Espagne", en: "Spain", currency: "EUR" },
  { code: "IT", fr: "Italie", en: "Italy", currency: "EUR" },
  { code: "PT", fr: "Portugal", en: "Portugal", currency: "EUR" },
  { code: "NL", fr: "Pays-Bas", en: "Netherlands", currency: "EUR" },
  { code: "AT", fr: "Autriche", en: "Austria", currency: "EUR" },
  { code: "PL", fr: "Pologne", en: "Poland", currency: "PLN" },
  { code: "RO", fr: "Roumanie", en: "Romania", currency: "RON" },
  { code: "SE", fr: "Suède", en: "Sweden", currency: "SEK" },
  { code: "NO", fr: "Norvège", en: "Norway", currency: "NOK" },
  { code: "DK", fr: "Danemark", en: "Denmark", currency: "DKK" },
  { code: "FI", fr: "Finlande", en: "Finland", currency: "EUR" },
  { code: "GR", fr: "Grèce", en: "Greece", currency: "EUR" },
  { code: "MU", fr: "Maurice", en: "Mauritius", currency: "MUR" },
  { code: "KM", fr: "Comores", en: "Comoros", currency: "KMF" },
  { code: "SC", fr: "Seychelles", en: "Seychelles", currency: "SCR" },
  { code: "SN", fr: "Sénégal", en: "Senegal", currency: "XOF", pilot: true },
  { code: "CI", fr: "Côte d'Ivoire", en: "Ivory Coast", currency: "XOF", pilot: true },
  { code: "ML", fr: "Mali", en: "Mali", currency: "XOF" },
  { code: "BF", fr: "Burkina Faso", en: "Burkina Faso", currency: "XOF" },
  { code: "BJ", fr: "Bénin", en: "Benin", currency: "XOF" },
  { code: "TG", fr: "Togo", en: "Togo", currency: "XOF" },
  { code: "NE", fr: "Niger", en: "Niger", currency: "XOF" },
  { code: "GN", fr: "Guinée", en: "Guinea", currency: "GNF" },
  { code: "CM", fr: "Cameroun", en: "Cameroon", currency: "XAF" },
  { code: "GA", fr: "Gabon", en: "Gabon", currency: "XAF" },
  { code: "CG", fr: "Congo", en: "Congo", currency: "XAF" },
  { code: "CD", fr: "République démocratique du Congo", en: "DR Congo", currency: "CDF" },
  { code: "TD", fr: "Tchad", en: "Chad", currency: "XAF" },
  { code: "MA", fr: "Maroc", en: "Morocco", currency: "MAD" },
  { code: "DZ", fr: "Algérie", en: "Algeria", currency: "DZD" },
  { code: "TN", fr: "Tunisie", en: "Tunisia", currency: "TND" },
  { code: "EG", fr: "Égypte", en: "Egypt", currency: "EGP" },
  { code: "KE", fr: "Kenya", en: "Kenya", currency: "KES" },
  { code: "UG", fr: "Ouganda", en: "Uganda", currency: "UGX" },
  { code: "TZ", fr: "Tanzanie", en: "Tanzania", currency: "TZS" },
  { code: "RW", fr: "Rwanda", en: "Rwanda", currency: "RWF" },
  { code: "GH", fr: "Ghana", en: "Ghana", currency: "GHS" },
  { code: "NG", fr: "Nigeria", en: "Nigeria", currency: "NGN" },
  { code: "ZA", fr: "Afrique du Sud", en: "South Africa", currency: "ZAR" },
  { code: "MZ", fr: "Mozambique", en: "Mozambique", currency: "MZN" },
  { code: "BR", fr: "Brésil", en: "Brazil", currency: "BRL" },
  { code: "MX", fr: "Mexique", en: "Mexico", currency: "MXN" },
  { code: "AR", fr: "Argentine", en: "Argentina", currency: "ARS" },
  { code: "CO", fr: "Colombie", en: "Colombia", currency: "COP" },
  { code: "CL", fr: "Chili", en: "Chile", currency: "CLP" },
  { code: "HT", fr: "Haïti", en: "Haiti", currency: "HTG" },
  { code: "IN", fr: "Inde", en: "India", currency: "INR" },
  { code: "ID", fr: "Indonésie", en: "Indonesia", currency: "IDR" },
  { code: "PH", fr: "Philippines", en: "Philippines", currency: "PHP" },
  { code: "VN", fr: "Viêt Nam", en: "Vietnam", currency: "VND" },
  { code: "AU", fr: "Australie", en: "Australia", currency: "AUD" },
  { code: "NZ", fr: "Nouvelle-Zélande", en: "New Zealand", currency: "NZD" },
];

const BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

export function countryName(code: string | null | undefined, locale = "fr"): string {
  if (!code) return "";
  const country = BY_CODE.get(code);
  if (!country) return code;
  return locale === "en" ? country.en : country.fr;
}

export function isKnownCountry(code: string): boolean {
  return BY_CODE.has(code);
}

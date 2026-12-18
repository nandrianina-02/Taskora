import { readFile } from "node:fs/promises";
import { COUNTRIES, DEFAULT_ROLES, PERMISSION_CODES, PERMISSIONS, SENSITIVE_PERMISSIONS, CONTENT_SLUGS, LOCALES, parseUsd, type CategoryCode, type RoleCode } from "@taskora/shared";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import { FAQ } from "./faq.js";

const CATEGORIES: Array<{ code: CategoryCode; nameFr: string; nameEn: string; descriptionFr: string; descriptionEn: string }> = [
  { code: "SURVEY", nameFr: "Sondages", nameEn: "Surveys", descriptionFr: "Donner votre avis à des instituts d'études.", descriptionEn: "Share your opinion with research companies." },
  { code: "APP_GAME", nameFr: "Applications et jeux", nameEn: "Apps and games", descriptionFr: "Installer une application et atteindre les étapes indiquées.", descriptionEn: "Install an app and reach the listed steps." },
  { code: "SPONSORED", nameFr: "Offres sponsorisées", nameEn: "Sponsored offers", descriptionFr: "Essayer un service proposé par une marque.", descriptionEn: "Try a service offered by a brand." },
  { code: "VISIT", nameFr: "Visites et autres", nameEn: "Visits and other", descriptionFr: "Découvrir un site ou accomplir une action courte.", descriptionEn: "Discover a site or complete a short action." },
  { code: "MICROTASK", nameFr: "Micro-tâches", nameEn: "Micro-tasks", descriptionFr: "Des tâches confiées par Taskora, examinées par notre équipe.", descriptionEn: "Tasks assigned by Taskora and reviewed by our team." },
  { code: "VIDEO", nameFr: "Vidéos", nameEn: "Videos", descriptionFr: "Uniquement avec un partenaire qui autorise la rémunération du visionnage.", descriptionEn: "Only with a partner that allows paid viewing." },
];

const FLAGS = [
  { key: "referral", enabled: true, descriptionFr: "Programme de parrainage", descriptionEn: "Referral programme" },
  { key: "levels", enabled: true, descriptionFr: "Niveaux d'expérience des membres, sans effet financier", descriptionEn: "Member experience levels, with no financial effect" },
  { key: "videos", enabled: false, descriptionFr: "Catégorie Vidéos. À n'activer qu'avec un partenaire qui autorise la redistribution d'argent : AdMob l'interdit", descriptionEn: "Videos category. Enable only with a partner that allows cash redistribution: AdMob forbids it" },
  { key: "crypto_payouts", enabled: false, descriptionFr: "Retraits en cryptomonnaie. Vérifier d'abord la réglementation de chaque pays", descriptionEn: "Cryptocurrency withdrawals. Check each country's regulations first" },
];

/** Réseaux cités au CDC 7, créés en brouillon : aucun n'est actif sans contrat ni contrôle de conformité. */
const PARTNERS = [
  { slug: "bitlabs", adapter: "bitlabs", name: "BitLabs", websiteUrl: "https://bitlabs.ai", holdDays: 7, categories: ["SURVEY", "APP_GAME", "SPONSORED"] },
  { slug: "cpx-research", adapter: "cpx", name: "CPX Research", websiteUrl: "https://cpx-research.com", holdDays: 30, categories: ["SURVEY"] },
  { slug: "adgem", adapter: "adgem", name: "AdGem", websiteUrl: "https://adgem.com", holdDays: 14, categories: ["APP_GAME", "SPONSORED"] },
  { slug: "torox", adapter: "torox", name: "Torox", websiteUrl: "https://torox.io", holdDays: 14, categories: ["APP_GAME", "SPONSORED"] },
  { slug: "lootably", adapter: "lootably", name: "Lootably", websiteUrl: "https://lootably.com", holdDays: 14, categories: ["APP_GAME", "SPONSORED", "SURVEY"] },
];

/** Pays où PayPal Payouts verse des fonds, parmi ceux proposés. Madagascar n'en fait pas partie. */
const PAYPAL_COUNTRIES = ["FR", "BE", "CH", "LU", "CA", "US", "GB", "IE", "DE", "ES", "IT", "PT", "NL", "AT", "PL", "RO", "SE", "NO", "DK", "FI", "GR", "AU", "NZ", "MX"];

const mobileMoney = (code: string, name: string, destinationType: string, sortOrder: number): Prisma.PayoutChannelCreateManyInput => ({
  code,
  nameFr: name,
  nameEn: name,
  provider: "manual",
  mode: "MANUAL",
  destinationType,
  countries: ["MG"],
  currency: "MGA",
  minMicros: parseUsd("2"),
  maxMicros: parseUsd("100"),
  dailyMaxMicros: parseUsd("100"),
  monthlyMaxMicros: parseUsd("500"),
  feeFixedMicros: parseUsd("0.10"),
  feeBps: 100,
  etaHours: 48,
  requiredLevel: 1,
  sortOrder,
});

const crypto = (code: string, name: string, destinationType: string, currency: string, network: string, sortOrder: number): Prisma.PayoutChannelCreateManyInput => ({
  code,
  nameFr: name,
  nameEn: name,
  provider: "manual",
  mode: "MANUAL",
  destinationType,
  countries: [],
  currency,
  network,
  minMicros: parseUsd("20"),
  maxMicros: parseUsd("500"),
  dailyMaxMicros: parseUsd("500"),
  monthlyMaxMicros: parseUsd("2000"),
  feeFixedMicros: parseUsd("1.50"),
  etaHours: 72,
  requiredLevel: 3,
  noteFr: "Vérifiez que votre adresse accepte bien ce réseau : un envoi vers un autre réseau est perdu.",
  noteEn: "Check that your address accepts this network: funds sent to another network are lost.",
  sortOrder,
});

/**
 * Aucun moyen n'est proposé d'emblée : il faut d'abord qu'une personne ait
 * constaté un virement réel dans le pays (CDC 31.20).
 */
const CHANNELS: Prisma.PayoutChannelCreateManyInput[] = [
  mobileMoney("MVOLA", "MVola", "PHONE_MVOLA", 10),
  mobileMoney("ORANGE_MONEY", "Orange Money", "PHONE_ORANGE", 20),
  mobileMoney("AIRTEL_MONEY", "Airtel Money", "PHONE_AIRTEL", 30),
  {
    code: "PAYPAL",
    nameFr: "PayPal",
    nameEn: "PayPal",
    provider: "manual",
    mode: "MANUAL",
    destinationType: "EMAIL_PAYPAL",
    countries: PAYPAL_COUNTRIES,
    currency: "USD",
    minMicros: parseUsd("5"),
    maxMicros: parseUsd("200"),
    dailyMaxMicros: parseUsd("200"),
    monthlyMaxMicros: parseUsd("1000"),
    feeBps: 200,
    etaHours: 48,
    requiredLevel: 1,
    sortOrder: 40,
  },
  crypto("USDT_TRC20", "USDT (TRON)", "TRON", "USDT", "TRC-20", 50),
  crypto("USDC_POLYGON", "USDC (Polygon)", "EVM", "USDC", "Polygon", 60),
  crypto("BTC", "Bitcoin", "BITCOIN", "BTC", "Bitcoin", 70),
];

async function readContent(slug: string, locale: string): Promise<{ title: string; summary: string; body: string }> {
  const text = (await readFile(new URL(`../../content/${locale}/${slug}.md`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const match = /^title: (.+)\nsummary: (.+)\n\n([\s\S]+)$/.exec(text);
  if (!match) throw new Error(`En-tête illisible dans content/${locale}/${slug}.md`);
  return { title: match[1]!, summary: match[2]!, body: match[3]!.trim() };
}

/**
 * Données indispensables au fonctionnement. Relançable à chaque déploiement :
 * ce qui a été modifié dans l'administration n'est jamais écrasé.
 */
export async function seedReferenceData(db: PrismaClient): Promise<void> {
  for (const code of PERMISSION_CODES) {
    const data = { description: PERMISSIONS[code], sensitive: SENSITIVE_PERMISSIONS.includes(code) };
    await db.permission.upsert({ where: { code }, create: { code, ...data }, update: data });
  }
  for (const [code, role] of Object.entries(DEFAULT_ROLES) as Array<[RoleCode, (typeof DEFAULT_ROLES)[RoleCode]]>) {
    const existing = await db.role.findUnique({ where: { code } });
    if (!existing) {
      await db.role.create({ data: { code, nameFr: role.nameFr, nameEn: role.nameEn, description: role.description, system: true, permissions: { create: role.permissions.map((permissionCode) => ({ permissionCode })) } } });
    } else if (code === "ADMIN") {
      // Une permission ajoutée par une mise à jour revient aux administrateurs.
      await db.rolePermission.createMany({ data: PERMISSION_CODES.map((permissionCode) => ({ roleCode: "ADMIN", permissionCode })), skipDuplicates: true });
    }
  }

  await db.country.createMany({ data: COUNTRIES.map((country) => ({ code: country.code, nameFr: country.fr, nameEn: country.en, currency: country.currency, enabled: country.pilot ?? false })), skipDuplicates: true });
  await db.offerCategory.createMany({ data: CATEGORIES.map((category, sortOrder) => ({ ...category, sortOrder })), skipDuplicates: true });
  await db.featureFlag.createMany({ data: FLAGS, skipDuplicates: true });
  await db.payoutChannel.createMany({ data: CHANNELS, skipDuplicates: true });

  await db.partner.upsert({
    where: { slug: "taskora" },
    create: { slug: "taskora", adapter: "internal", name: "Taskora", internal: true, status: "ACTIVE", connectionStatus: "OK", holdDays: 0, allCountries: true, categories: { create: { categoryCode: "MICROTASK" } } },
    update: {},
  });
  for (const { categories, ...partner } of PARTNERS) {
    await db.partner.upsert({ where: { slug: partner.slug }, create: { ...partner, categories: { create: categories.map((categoryCode) => ({ categoryCode })) } }, update: {} });
  }

  if ((await db.faqEntry.count()) === 0) await db.faqEntry.createMany({ data: FAQ.map((entry, index) => ({ ...entry, sortOrder: index * 10 })) });
  for (const slug of CONTENT_SLUGS) {
    for (const locale of LOCALES) {
      if (await db.contentPage.count({ where: { slug, locale } })) continue;
      await db.contentPage.create({ data: { slug, locale, version: 1, ...(await readContent(slug, locale)) } });
    }
  }
}

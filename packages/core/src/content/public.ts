import type { Locale } from "@taskora/shared";
import type { Context } from "../platform/context.js";
import { SETTING_KEYS, SETTINGS } from "../platform/settings.js";

const PUBLIC_FLAGS = ["referral", "levels", "videos", "crypto_payouts"] as const;

/**
 * Ce que le site public et l'application ont besoin de connaître avant toute
 * connexion. Rien de ce qui est renvoyé ici n'est secret (CDC 21).
 */
export async function publicSettings(ctx: Context) {
  const all = await ctx.settings.all();
  const values = Object.fromEntries(SETTING_KEYS.filter((key) => SETTINGS[key].public).map((key) => [key, all[key]]));
  const flags = Object.fromEntries(await Promise.all(PUBLIC_FLAGS.map(async (flag) => [flag, await ctx.settings.flag(flag)] as const)));
  return {
    values,
    flags,
    turnstileSiteKey: ctx.config.TURNSTILE_SITE_KEY ?? null,
    googleEnabled: Boolean(ctx.config.GOOGLE_CLIENT_ID && ctx.config.GOOGLE_CLIENT_SECRET),
    pushKey: ctx.config.VAPID_PUBLIC_KEY ?? null,
    environment: ctx.config.APP_ENV,
  };
}

export async function publicCountries(ctx: Context) {
  return ctx.db.country.findMany({
    where: { OR: [{ enabled: true }, { signupAllowed: true }] },
    orderBy: { nameFr: "asc" },
    select: { code: true, nameFr: true, nameEn: true, currency: true, enabled: true, signupAllowed: true, minAge: true },
  });
}

/** Les nombres affichés sont ceux du catalogue réel : jamais d'estimation (CDC 3.1). */
export async function publicCategories(ctx: Context) {
  const [categories, counts] = await Promise.all([
    ctx.db.offerCategory.findMany({ where: { enabled: true }, orderBy: { sortOrder: "asc" }, select: { code: true, nameFr: true, nameEn: true, descriptionFr: true, descriptionEn: true } }),
    ctx.db.offer.groupBy({
      by: ["categoryCode"],
      where: { status: "ACTIVE", personal: false, partner: { status: "ACTIVE" }, OR: [{ expiresAt: null }, { expiresAt: { gt: ctx.now() } }] },
      _count: true,
    }),
  ]);
  const byCode = new Map(counts.map((row) => [row.categoryCode, row._count]));
  return categories.map((category) => ({ ...category, activeOffers: byCode.get(category.code) ?? 0 }));
}

/** Moyens de retrait réellement ouverts, avec leurs frais : aucune promesse sur ceux qui ne le sont pas (CDC 10, 11). */
export async function publicChannels(ctx: Context) {
  const channels = await ctx.db.payoutChannel.findMany({
    where: { enabled: true, operationalConfirmedAt: { not: null } },
    orderBy: { sortOrder: "asc" },
    select: { code: true, nameFr: true, nameEn: true, mode: true, countries: true, currency: true, network: true, minMicros: true, maxMicros: true, feeFixedMicros: true, feeBps: true, etaHours: true, requiredLevel: true, noteFr: true, noteEn: true },
  });
  return channels;
}

export async function publicTestimonials(ctx: Context) {
  return ctx.db.testimonial.findMany({ where: { approved: true }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, displayName: true, country: true, body: true, createdAt: true } });
}

/**
 * Aperçu du catalogue pour la page d'accueil : quelques missions réellement
 * actives, sans compte. On applique les mêmes filtres que le catalogue des
 * membres (partenaire actif, catégorie ouverte, dates, vidéos), sauf le pays,
 * inconnu ici : chaque mission indique donc où elle est disponible (CDC 3.1, 32).
 * Rien n'est compté comme affichage : ce n'est pas une impression du membre.
 */
export async function publicOffers(ctx: Context, locale: Locale, limit = 6) {
  const now = ctx.now();
  const hidden = (await ctx.settings.flag("videos")) ? [] : ["VIDEO"];
  const rows = await ctx.db.offer.findMany({
    where: {
      status: "ACTIVE",
      personal: false,
      partner: { status: "ACTIVE" },
      category: { enabled: true },
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ...(hidden.length ? [{ categoryCode: { notIn: hidden } }] : []),
      ],
    },
    orderBy: [{ featured: "desc" }, { completions: "desc" }, { rewardMicros: "desc" }, { id: "asc" }],
    take: limit,
    select: {
      id: true,
      title: true,
      requirements: true,
      translations: true,
      categoryCode: true,
      rewardMicros: true,
      variableReward: true,
      estimatedMinutes: true,
      countries: true,
      partner: { select: { name: true, logoUrl: true, internal: true } },
    },
  });
  return rows.map(({ translations, categoryCode, ...row }) => {
    const translated = (translations as Record<string, { title?: string; requirements?: string }> | null)?.[locale];
    return { ...row, title: translated?.title ?? row.title, requirements: translated?.requirements ?? row.requirements, category: categoryCode };
  });
}

import type { Offer, Prisma, User } from "@taskora/database";
import type { NormalizedOffer } from "@taskora/partner-engine";
import { parseUsd, type Locale } from "@taskora/shared";
import type { offersQuery, z } from "@taskora/validation";
import { ipReputation } from "../fraud/risk.js";
import { adapterContext, partnerUserRef } from "../partners/credentials.js";
import { toJson, type Context, type Origin } from "../platform/context.js";
import { conflict, DomainError, notFound } from "../platform/errors.js";
import { randomCode } from "../platform/crypto.js";
import { loadRuleBook, splitReward } from "../rewards/rules.js";
import { enforceLimit } from "../platform/store.js";
import { allowedCountries } from "./sync.js";

export interface Viewer {
  user: User;
  /** L'équipe voit les partenaires en cours de test, les membres non. */
  staff: boolean;
}

type OfferRow = Offer & { partner: { slug: string; name: string; logoUrl: string | null; internal: boolean; holdDays: number } };

const PARTNER_FIELDS = { slug: true, name: true, logoUrl: true, internal: true, holdDays: true } as const;

export function offerView(offer: OfferRow, locale: Locale) {
  const translation = (offer.translations as Record<string, { title?: string; description?: string; requirements?: string }> | null)?.[locale];
  return {
    id: offer.id,
    partner: { slug: offer.partner.slug, name: offer.partner.name, logoUrl: offer.partner.logoUrl, internal: offer.partner.internal },
    category: offer.categoryCode,
    title: translation?.title ?? offer.title,
    description: translation?.description ?? offer.description,
    requirements: translation?.requirements ?? offer.requirements,
    imageUrl: offer.imageUrl,
    rewardMicros: offer.rewardMicros,
    variableReward: offer.variableReward,
    estimatedMinutes: offer.estimatedMinutes,
    devices: offer.devices,
    launchMethod: offer.launchMethod,
    repeatable: offer.repeatable,
    featured: offer.featured,
    holdDays: offer.partner.holdDays,
    expiresAt: offer.expiresAt,
    createdAt: offer.createdAt,
  };
}
export type OfferView = ReturnType<typeof offerView>;

/**
 * Filtre d'éligibilité unique, partagé par la liste, la fiche et le démarrage :
 * une mission indisponible dans le pays de l'utilisateur n'apparaît nulle part
 * (CDC 32).
 */
async function eligibility(ctx: Context, { user, staff }: Viewer): Promise<Prisma.OfferWhereInput> {
  const now = ctx.now();
  const hidden = (await ctx.settings.flag("videos")) ? [] : ["VIDEO"];
  return {
    status: "ACTIVE",
    personal: false,
    OR: [{ countries: { has: user.country } }, { countries: { has: "*" } }],
    partner: { status: staff ? { in: ["ACTIVE", "TESTING"] } : "ACTIVE" },
    category: { enabled: true },
    AND: [
      { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
      { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      ...(hidden.length ? [{ categoryCode: { notIn: hidden } }] : []),
    ],
  };
}

async function assertCountryOpen(ctx: Context, code: string): Promise<void> {
  const country = await ctx.db.country.findUnique({ where: { code } });
  if (!country?.enabled) throw new DomainError("COUNTRY_CLOSED", "Les missions ne sont pas encore ouvertes dans votre pays", 403);
}

export async function listOffers(ctx: Context, viewer: Viewer, query: z.output<typeof offersQuery>, locale: Locale) {
  const country = await ctx.db.country.findUnique({ where: { code: viewer.user.country } });
  const empty = { items: [] as OfferView[], total: 0, page: query.page, perPage: query.perPage, countryOpen: Boolean(country?.enabled), partners: [] as Array<{ slug: string; name: string }>, categories: [] as string[] };
  if (!country?.enabled) return empty;

  const base = await eligibility(ctx, viewer);
  const filters: Prisma.OfferWhereInput[] = [];
  if (query.q) filters.push({ OR: [{ title: { contains: query.q, mode: "insensitive" } }, { description: { contains: query.q, mode: "insensitive" } }, { partner: { name: { contains: query.q, mode: "insensitive" } } }] });
  if (query.category?.length) filters.push({ categoryCode: { in: query.category } });
  if (query.partner?.length) filters.push({ partner: { slug: { in: query.partner } } });
  if (query.minReward) filters.push({ rewardMicros: { gte: parseUsd(query.minReward) } });
  if (query.maxReward) filters.push({ rewardMicros: { lte: parseUsd(query.maxReward) } });
  if (query.maxMinutes) filters.push({ estimatedMinutes: { lte: query.maxMinutes } });
  if (query.device) filters.push({ OR: [{ devices: { isEmpty: true } }, { devices: { has: query.device } }] });
  // Une mission terminée et non répétable quitte la liste, mais pas l'historique.
  filters.push({ NOT: { repeatable: false, userOffers: { some: { userId: viewer.user.id, status: { in: ["SUBMITTED", "PENDING", "COMPLETED", "REJECTED", "CANCELLED", "DISPUTED"] } } } } });

  const where: Prisma.OfferWhereInput = { AND: [base, ...filters] };
  const orderBy: Prisma.OfferOrderByWithRelationInput[] = {
    recent: [{ createdAt: "desc" as const }],
    reward: [{ rewardMicros: "desc" as const }],
    duration: [{ estimatedMinutes: { sort: "asc" as const, nulls: "last" as const } }, { rewardMicros: "desc" as const }],
    recommended: [{ featured: "desc" as const }, { completions: "desc" as const }, { rewardMicros: "desc" as const }],
  }[query.sort];

  const [rows, total, partners, categories] = await Promise.all([
    ctx.db.offer.findMany({ where, orderBy: [...orderBy, { id: "asc" }], skip: (query.page - 1) * query.perPage, take: query.perPage, include: { partner: { select: PARTNER_FIELDS } } }),
    ctx.db.offer.count({ where }),
    ctx.db.partner.findMany({ where: { offers: { some: base } }, select: { slug: true, name: true }, orderBy: { name: "asc" } }),
    // Catégories où le membre a au moins une mission : un filtre qui ne peut rien donner
    // (catégorie vide, vidéos désactivées) n'est pas proposé.
    ctx.db.offer.groupBy({ by: ["categoryCode"], where: base }),
  ]);
  if (rows.length) {
    // Compteur d'affichages : approximatif par nature, il ne retarde pas la réponse.
    void ctx.db.offer.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { impressions: { increment: 1 } } }).catch(() => undefined);
  }
  return { items: rows.map((row) => offerView(row, locale)), total, page: query.page, perPage: query.perPage, countryOpen: true, partners, categories: categories.map((row) => row.categoryCode) };
}

export async function getOffer(ctx: Context, viewer: Viewer, id: string, locale: Locale) {
  const mine = await ctx.db.userOffer.findUnique({ where: { userId_offerId: { userId: viewer.user.id, offerId: id } } });
  const open = await ctx.db.offer.findFirst({ where: { AND: [{ id }, await eligibility(ctx, viewer)] }, include: { partner: { select: PARTNER_FIELDS }, manualTask: true } });
  // Une mission déjà commencée reste consultable après son retrait (CDC 6.5).
  const offer = open ?? (mine ? await ctx.db.offer.findUnique({ where: { id }, include: { partner: { select: PARTNER_FIELDS }, manualTask: true } }) : null);
  if (!offer) throw notFound("Mission");

  const rules = await loadRuleBook(ctx.db, ctx.settings, ctx.now());
  const rule = rules.for({ partnerId: offer.partnerId, categoryCode: offer.categoryCode, offerId: offer.id });
  const done = new Set((mine?.progress as { goals?: string[] } | undefined)?.goals ?? []);
  const task = offer.manualTask;
  const instructions = (offer.translations as Record<string, { instructions?: string }> | null)?.[locale]?.instructions;
  return {
    ...offerView(offer, locale),
    available: Boolean(open),
    goals: (offer.goals as unknown as Array<{ id: string; name: string; payoutMicros: string; minutes?: number }>).map((goal) => ({
      id: goal.id,
      name: goal.name,
      minutes: goal.minutes ?? null,
      rewardMicros: splitReward(BigInt(goal.payoutMicros), rule).user,
      reached: done.has(goal.id),
    })),
    status: mine?.status ?? null,
    startedAt: mine?.startedAt ?? null,
    // Sert à ne saluer une validation que lorsqu'elle est récente (voir useCelebrateOnce).
    completedAt: mine?.completedAt ?? null,
    task: task
      ? {
          id: task.id,
          instructions: instructions ?? task.instructions,
          fields: task.fields,
          proofRequired: task.proofRequired,
          reviewHours: task.reviewHours,
          validation: task.validation,
          placesLeft: Math.max(task.maxPlaces - task.placesTaken, 0),
          maxPlaces: task.maxPlaces,
        }
      : null,
  };
}

export interface LaunchResult {
  clickId: string;
  trackingRef: string;
  method: "REDIRECT" | "IFRAME" | "INTERNAL";
  url: string | null;
}

export async function startOffer(ctx: Context, viewer: Viewer, offerId: string, origin: Origin, locale: Locale): Promise<LaunchResult> {
  const { user } = viewer;
  if (!user.emailVerifiedAt) throw new DomainError("EMAIL_UNVERIFIED", "Confirmez votre adresse e-mail avant de commencer", 403);
  if (user.status !== "ACTIVE" && user.status !== "LIMITED") throw new DomainError("ACCOUNT_RESTRICTED", "Votre compte ne permet pas de commencer une mission", 403);
  await assertCountryOpen(ctx, user.country);
  await enforceLimit(ctx.store, "offer-start", user.id, 60, 3600);

  const offer = await ctx.db.offer.findFirst({ where: { AND: [{ id: offerId }, { OR: [await eligibility(ctx, viewer), { personal: true, status: "ACTIVE" }] }] }, include: { partner: true, manualTask: true } });
  if (!offer) throw conflict("OFFER_UNAVAILABLE", "Cette mission n'est plus disponible");
  // Compte sous vérification : seules restent les missions à faible enjeu (CDC 12.5).
  if (user.status === "LIMITED" && !["SURVEY", "MICROTASK"].includes(offer.categoryCode)) {
    throw new DomainError("ACCOUNT_LIMITED", "Cette catégorie est temporairement limitée sur votre compte", 403);
  }

  const reputation = await ipReputation(ctx, origin.ip);
  const result = await ctx.db.$transaction(async (tx) => {
    const previous = await tx.userOffer.findUnique({ where: { userId_offerId: { userId: user.id, offerId } } });
    const finished = previous && ["SUBMITTED", "PENDING", "COMPLETED", "REJECTED", "CANCELLED", "DISPUTED"].includes(previous.status);
    const multiStep = (offer.goals as unknown[]).length > 1;
    if (finished && !offer.repeatable && !(multiStep && previous.status === "PENDING")) throw conflict("OFFER_DONE", "Vous avez déjà réalisé cette mission");

    if (offer.manualTask && previous?.status !== "STARTED") {
      const taken = await tx.$executeRaw`UPDATE manual_tasks SET "placesTaken" = "placesTaken" + 1 WHERE id = ${offer.manualTask.id} AND "placesTaken" < "maxPlaces"`;
      if (taken === 0) throw conflict("TASK_FULL", "Toutes les places de cette mission sont prises");
    }
    const click = await tx.offerClick.create({
      data: {
        trackingRef: randomCode(12),
        userId: user.id,
        offerId,
        partnerId: offer.partnerId,
        ipHash: origin.ip ? ctx.cipher.fingerprint("ip", origin.ip) : null,
        country: origin.country ?? reputation.country,
        deviceHash: origin.deviceId ? ctx.cipher.fingerprint("device", origin.deviceId) : null,
        userAgent: origin.userAgent?.slice(0, 300),
        vpn: reputation.vpn,
      },
    });
    await tx.userOffer.upsert({
      where: { userId_offerId: { userId: user.id, offerId } },
      create: { userId: user.id, offerId },
      update: previous?.status === "PENDING" ? {} : { status: "STARTED", startedAt: ctx.now(), completedAt: null },
    });
    await tx.offer.update({ where: { id: offerId }, data: { starts: { increment: 1 } } });
    return click;
  });

  let url: string | null = null;
  if (offer.launchMethod !== "INTERNAL") {
    const { adapter, context } = await adapterContext(ctx, offer.partner);
    try {
      url = adapter.launchUrl(context, {
        clickId: result.id,
        userRef: await partnerUserRef(ctx, offer.partnerId, user.id),
        offer: { externalId: offer.externalId, launchUrl: offer.launchUrl, category: offer.categoryCode },
        country: user.country,
        locale,
        ip: origin.ip,
        userAgent: origin.userAgent,
      });
    } catch (error) {
      ctx.logger.error({ err: error, offerId }, "Lancement de mission impossible");
      throw new DomainError("OFFER_LAUNCH", "Cette mission ne peut pas être ouverte pour le moment", 502);
    }
  }
  return { clickId: result.id, trackingRef: result.trackingRef, method: offer.launchMethod, url };
}

// --- Sondages personnels ----------------------------------------------------

interface CachedOffer extends Omit<NormalizedOffer, "payoutMicros" | "goals" | "expiresAt"> {
  payoutMicros: string;
  goals: Array<{ id: string; name: string; payoutMicros: string; minutes?: number }>;
}

async function personalFrom(ctx: Context, user: User, partnerId: string, origin: Origin): Promise<CachedOffer[]> {
  const key = `personal:${partnerId}:${user.id}`;
  const cached = await ctx.store.get<CachedOffer[]>(key);
  if (cached) return cached;
  const partner = await ctx.db.partner.findUniqueOrThrow({ where: { id: partnerId } });
  const { adapter, context } = await adapterContext(ctx, partner);
  if (!adapter.fetchPersonalOffers) return [];
  const found = await adapter.fetchPersonalOffers(context, {
    userRef: await partnerUserRef(ctx, partnerId, user.id),
    ip: origin.ip,
    userAgent: origin.userAgent,
    country: user.country,
    locale: user.locale === "en" ? "en" : "fr",
  });
  const list = JSON.parse(JSON.stringify(found, (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value))) as CachedOffer[];
  await ctx.store.set(key, list, 120);
  return list;
}

/** Missions calculées en direct pour cette personne, partenaire par partenaire. */
export async function listPersonalOffers(ctx: Context, viewer: Viewer, origin: Origin) {
  const { user, staff } = viewer;
  const country = await ctx.db.country.findUnique({ where: { code: user.country } });
  if (!country?.enabled || !user.emailVerifiedAt) return { items: [], unavailable: [] };
  const partners = (
    await ctx.db.partner.findMany({ where: { internal: false, status: staff ? { in: ["ACTIVE", "TESTING"] } : "ACTIVE" }, include: { countries: true } })
  ).filter((partner) => ctx.partners.get(partner.adapter).capabilities.personal && allowedCountries([user.country], partner).length > 0);
  const rules = await loadRuleBook(ctx.db, ctx.settings, ctx.now());
  const taken = new Set(
    (await ctx.db.userOffer.findMany({ where: { userId: user.id, offer: { personal: true }, status: { not: "STARTED" } }, select: { offer: { select: { partnerId: true, externalId: true } } } })).map((item) => `${item.offer.partnerId}:${item.offer.externalId}`),
  );
  const unavailable: string[] = [];
  const lists = await Promise.all(
    partners.map(async (partner) => {
      try {
        return (await personalFrom(ctx, user, partner.id, origin))
          .filter((offer) => !taken.has(`${partner.id}:${offer.externalId}`))
          .map((offer) => ({
            partner: { slug: partner.slug, name: partner.name, logoUrl: partner.logoUrl },
            externalId: offer.externalId,
            category: offer.category,
            title: offer.title,
            description: offer.description,
            imageUrl: offer.imageUrl ?? null,
            estimatedMinutes: offer.minutes ?? null,
            rewardMicros: splitReward(BigInt(offer.payoutMicros), rules.for({ partnerId: partner.id, categoryCode: offer.category, offerId: null })).user,
          }));
      } catch (error) {
        ctx.logger.warn({ err: error, partner: partner.slug }, "Missions personnelles indisponibles");
        unavailable.push(partner.name);
        return [];
      }
    }),
  );
  return { items: lists.flat().sort((a, b) => Number(b.rewardMicros - a.rewardMicros)), unavailable };
}

export async function startPersonalOffer(ctx: Context, viewer: Viewer, input: { partner: string; externalId: string }, origin: Origin, locale: Locale): Promise<LaunchResult> {
  const partner = await ctx.db.partner.findUnique({ where: { slug: input.partner }, include: { countries: true } });
  if (!partner || partner.internal || !(partner.status === "ACTIVE" || (viewer.staff && partner.status === "TESTING"))) throw conflict("OFFER_UNAVAILABLE", "Cette mission n'est plus disponible");
  // Le montant vient de la liste obtenue du partenaire, jamais du navigateur.
  const offer = (await personalFrom(ctx, viewer.user, partner.id, origin)).find((item) => item.externalId === input.externalId);
  if (!offer) throw conflict("OFFER_UNAVAILABLE", "Ce sondage n'est plus disponible");
  const rules = await loadRuleBook(ctx.db, ctx.settings, ctx.now());
  const payoutMicros = BigInt(offer.payoutMicros);
  const data = {
    categoryCode: offer.category,
    title: offer.title,
    description: offer.description,
    requirements: offer.requirements ?? null,
    imageUrl: offer.imageUrl ?? null,
    payoutMicros,
    rewardMicros: splitReward(payoutMicros, rules.for({ partnerId: partner.id, categoryCode: offer.category, offerId: null })).user,
    countries: [viewer.user.country],
    estimatedMinutes: offer.minutes ?? null,
    goals: toJson(offer.goals ?? []),
    launchUrl: offer.launchUrl ?? null,
    lastSeenAt: ctx.now(),
    status: "ACTIVE" as const,
    personal: true,
  };
  const row = await ctx.db.offer.upsert({ where: { partnerId_externalId: { partnerId: partner.id, externalId: offer.externalId } }, create: { ...data, partnerId: partner.id, externalId: offer.externalId }, update: data });
  return startOffer(ctx, viewer, row.id, origin, locale);
}

export async function missionHistory(ctx: Context, userId: string, query: { page: number; perPage: number; status?: string[] }, locale: Locale) {
  const where: Prisma.UserOfferWhereInput = { userId, ...(query.status?.length ? { status: { in: query.status as never[] } } : {}) };
  const [rows, total] = await Promise.all([
    ctx.db.userOffer.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
      include: { offer: { include: { partner: { select: PARTNER_FIELDS }, conversions: { where: { userId }, orderBy: { createdAt: "desc" }, include: { reward: true } }, manualTask: { include: { submissions: { where: { userId } } } } } } },
    }),
    ctx.db.userOffer.count({ where }),
  ]);
  return {
    items: rows.map((row) => {
      const submission = row.offer.manualTask?.submissions[0];
      return {
        id: row.id,
        status: row.status,
        startedAt: row.startedAt,
        updatedAt: row.updatedAt,
        offer: offerView(row.offer, locale),
        submission: submission ? { id: submission.id, status: submission.status, rejectionReason: submission.rejectionReason } : null,
        conversions: row.offer.conversions.map((conversion) => ({
          id: conversion.id,
          reference: conversion.reference,
          status: conversion.status,
          goalName: conversion.goalName,
          createdAt: conversion.createdAt,
          contested: conversion.contested,
          rewardMicros: conversion.reward ? conversion.reward.userMicros + conversion.reward.bonusMicros : 0n,
          rewardStatus: conversion.reward?.status ?? null,
          availableAt: conversion.reward?.availableAt ?? null,
        })),
      };
    }),
    total,
    page: query.page,
    perPage: query.perPage,
  };
}

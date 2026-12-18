import type { Partner, PartnerCategory, PartnerCountry } from "@taskora/database";
import type { NormalizedOffer } from "@taskora/partner-engine";
import { alertTeam } from "../communication/notify.js";
import { adapterContext } from "../partners/credentials.js";
import { toJson, type Context } from "../platform/context.js";
import { notFound } from "../platform/errors.js";
import { loadRuleBook, splitReward } from "../rewards/rules.js";

type PartnerWithScope = Partner & { countries: PartnerCountry[]; categories: PartnerCategory[] };

/** Croise les pays de l'offre et ceux que le contrat autorise. Vide : à écarter. */
export function allowedCountries(offerCountries: string[], partner: Pick<PartnerWithScope, "allCountries" | "countries">): string[] {
  const contract = partner.countries.filter((item) => item.enabled).map((item) => item.country);
  const worldwide = offerCountries.length === 0 || offerCountries.includes("*");
  if (partner.allCountries) return worldwide ? ["*"] : offerCountries;
  return worldwide ? contract : offerCountries.filter((country) => contract.includes(country));
}

/**
 * Importe le catalogue d'un partenaire (CDC 7.4). Une réponse vide ou en
 * erreur ne retire rien : mieux vaut un catalogue d'hier qu'une page blanche,
 * et les offres trop anciennes sont retirées par une tâche distincte.
 */
export async function syncPartner(ctx: Context, partnerId: string): Promise<{ status: string; imported: number; updated: number; disabled: number; skipped: number }> {
  const partner = await ctx.db.partner.findUnique({ where: { id: partnerId }, include: { countries: true, categories: true } });
  if (!partner) throw notFound("Partenaire");
  const counts = { imported: 0, updated: 0, disabled: 0, skipped: 0 };
  if (partner.internal || !["ACTIVE", "TESTING"].includes(partner.status)) return { status: "SKIPPED", ...counts };
  if (!(await ctx.store.claim(`sync:${partnerId}`, 600))) return { status: "BUSY", ...counts };

  const started = ctx.now();
  const log = await ctx.db.partnerSyncLog.create({ data: { partnerId, status: "RUNNING" } });
  try {
    const { adapter, context } = await adapterContext(ctx, partner);
    const offers: NormalizedOffer[] = [];
    if (adapter.wallOffer) offers.push(adapter.wallOffer(context));
    const catalog = adapter.capabilities.catalog && adapter.fetchOffers ? await adapter.fetchOffers(context) : [];
    offers.push(...catalog);

    const rules = await loadRuleBook(ctx.db, ctx.settings, started);
    const enabled = new Set(partner.categories.filter((item) => item.enabled).map((item) => item.categoryCode));
    const existing = new Map(
      (await ctx.db.offer.findMany({ where: { partnerId, personal: false }, select: { id: true, externalId: true, status: true } })).map((offer) => [offer.externalId, offer]),
    );
    const seen = new Set<string>();

    for (let index = 0; index < offers.length; index += 40) {
      await Promise.all(
        offers.slice(index, index + 40).map(async (offer) => {
          const countries = allowedCountries(offer.countries, partner);
          const allowed = enabled.size === 0 || enabled.has(offer.category);
          if (countries.length === 0 || !allowed || seen.has(offer.externalId)) {
            counts.skipped += 1;
            return;
          }
          seen.add(offer.externalId);
          const current = existing.get(offer.externalId);
          const reward = splitReward(offer.payoutMicros, rules.for({ partnerId, categoryCode: offer.category, offerId: current?.id ?? null })).user;
          const data = {
            categoryCode: offer.category,
            title: offer.title,
            description: offer.description,
            requirements: offer.requirements || null,
            imageUrl: offer.imageUrl ?? null,
            payoutMicros: offer.payoutMicros,
            rewardMicros: reward,
            variableReward: offer.variable ?? false,
            countries,
            devices: offer.devices,
            estimatedMinutes: offer.minutes ?? null,
            goals: toJson(offer.goals ?? []),
            launchUrl: offer.launchUrl ?? null,
            repeatable: offer.repeatable ?? false,
            expiresAt: offer.expiresAt ?? null,
            lastSeenAt: started,
          };
          if (current) {
            // Une mission mise en pause par l'équipe le reste malgré l'import.
            await ctx.db.offer.update({ where: { id: current.id }, data: { ...data, status: current.status === "PAUSED" ? "PAUSED" : "ACTIVE" } });
            counts.updated += 1;
          } else {
            await ctx.db.offer.create({ data: { ...data, partnerId, externalId: offer.externalId, status: "ACTIVE" } });
            counts.imported += 1;
          }
        }),
      );
    }

    const emptied = adapter.capabilities.catalog && catalog.length === 0 && existing.size > 5;
    if (!emptied) {
      counts.disabled = (await ctx.db.offer.updateMany({ where: { partnerId, personal: false, status: "ACTIVE", lastSeenAt: { lt: started } }, data: { status: "UNAVAILABLE" } })).count;
    }
    await ctx.db.$transaction([
      ctx.db.partner.update({ where: { id: partnerId }, data: { lastSyncAt: started, lastSyncError: emptied ? "Catalogue vide : offres existantes conservées" : null, consecutiveFailures: 0, connectionStatus: "OK", connectionCheckedAt: started } }),
      ctx.db.partnerSyncLog.update({ where: { id: log.id }, data: { status: emptied ? "EMPTY" : "SUCCESS", finishedAt: ctx.now(), ...counts } }),
    ]);
    return { status: emptied ? "EMPTY" : "SUCCESS", ...counts };
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    const updated = await ctx.db.partner.update({
      where: { id: partnerId },
      data: { lastSyncAt: started, lastSyncError: message, consecutiveFailures: { increment: 1 }, connectionStatus: "FAILED" },
    });
    await ctx.db.partnerSyncLog.update({ where: { id: log.id }, data: { status: "FAILED", error: message, finishedAt: ctx.now() } });
    ctx.logger.error({ err: error, partner: partner.slug }, "Synchronisation en échec");
    if (updated.consecutiveFailures === 3) await alertTeam(ctx, `Synchronisation en échec : ${partner.name}`, `Trois échecs de suite. Dernière erreur : ${message}`);
    return { status: "FAILED", ...counts };
  } finally {
    await ctx.store.delete(`sync:${partnerId}`);
  }
}

/** Met en file les partenaires dont l'intervalle est écoulé, en respectant leurs limites d'API. */
export async function queueDueSyncs(ctx: Context): Promise<{ queued: number }> {
  const partners = await ctx.db.partner.findMany({ where: { status: { in: ["ACTIVE", "TESTING"] }, internal: false } });
  let queued = 0;
  for (const partner of partners) {
    // Après des échecs, on espace les tentatives jusqu'à six fois l'intervalle.
    const factor = Math.min(1 + partner.consecutiveFailures, 6);
    const due = !partner.lastSyncAt || partner.lastSyncAt.getTime() + partner.syncIntervalMinutes * factor * 60_000 <= ctx.now().getTime();
    if (!due) continue;
    await ctx.queue.add("offers", "offers.sync", { partnerId: partner.id }, { jobId: `sync:${partner.id}:${Math.floor(ctx.now().getTime() / 60_000)}` });
    queued += 1;
  }
  return { queued };
}

/** Retire les missions expirées ou que le partenaire ne confirme plus (CDC 6.5). */
export async function retireOffers(ctx: Context): Promise<{ expired: number; stale: number; abandoned: number; placesFreed: number }> {
  const now = ctx.now();
  const staleHours = await ctx.settings.get("offers.staleHours");
  const expired = await ctx.db.offer.updateMany({ where: { status: { in: ["ACTIVE", "PAUSED"] }, expiresAt: { lte: now } }, data: { status: "EXPIRED" } });
  const stale = await ctx.db.offer.updateMany({
    where: { status: "ACTIVE", lastSeenAt: { lt: new Date(now.getTime() - staleHours * 3_600_000) }, partner: { internal: false } },
    data: { status: "UNAVAILABLE" },
  });

  // Une place réservée sur une micro-tâche revient au bout de 24 heures sans envoi.
  const idle = await ctx.db.userOffer.findMany({
    where: { status: "STARTED", startedAt: { lt: new Date(now.getTime() - 86_400_000) }, offer: { manualTask: { isNot: null } } },
    select: { id: true, offer: { select: { manualTask: { select: { id: true } } } } },
    take: 1_000,
  });
  let placesFreed = 0;
  for (const item of idle) {
    await ctx.db.$transaction(async (tx) => {
      const changed = await tx.userOffer.updateMany({ where: { id: item.id, status: "STARTED" }, data: { status: "EXPIRED" } });
      if (changed.count === 0) return;
      await tx.manualTask.updateMany({ where: { id: item.offer.manualTask!.id, placesTaken: { gt: 0 } }, data: { placesTaken: { decrement: 1 } } });
      placesFreed += 1;
    });
  }
  const validity = await ctx.settings.get("offers.clickValidityDays");
  const abandoned = await ctx.db.userOffer.updateMany({ where: { status: "STARTED", startedAt: { lt: new Date(now.getTime() - validity * 86_400_000) } }, data: { status: "EXPIRED" } });
  return { expired: expired.count, stale: stale.count, abandoned: abandoned.count, placesFreed };
}

/** Recalcule les récompenses affichées après un changement de répartition. */
export async function repriceOffers(ctx: Context): Promise<{ updated: number }> {
  const rules = await loadRuleBook(ctx.db, ctx.settings, ctx.now());
  let updated = 0;
  let cursor: string | undefined;
  for (;;) {
    const batch = await ctx.db.offer.findMany({
      where: { status: { in: ["ACTIVE", "PAUSED"] }, partner: { internal: false } },
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, partnerId: true, categoryCode: true, payoutMicros: true, rewardMicros: true },
    });
    if (batch.length === 0) return { updated };
    cursor = batch.at(-1)!.id;
    for (const offer of batch) {
      const reward = splitReward(offer.payoutMicros, rules.for({ partnerId: offer.partnerId, categoryCode: offer.categoryCode, offerId: offer.id })).user;
      if (reward === offer.rewardMicros) continue;
      await ctx.db.offer.update({ where: { id: offer.id }, data: { rewardMicros: reward } });
      updated += 1;
    }
  }
}

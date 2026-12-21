import type { PartnerStatus, Prisma } from "@taskora/database";
import { COMPLIANCE_ITEMS, isKnownCountry } from "@taskora/shared";
import type { AdapterSettings, ConnectionTest, PartnerAdapter } from "@taskora/partner-engine";
import type { partnerSchema, partnerUpdateSchema, z } from "@taskora/validation";
import { alertTeam } from "../communication/notify.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";
import { adapterContext, webhookUrl } from "./credentials.js";

const settingsOf = (settings: unknown): AdapterSettings => ({ settings: (settings ?? {}) as AdapterSettings["settings"] });

/**
 * Un partenaire dont la signature laisse la transaction ou le montant hors de
 * son champ ne peut recevoir de notifications que de ses propres serveurs :
 * sinon, une seule notification valide suffirait à en fabriquer d'autres
 * (CDC 7.5, 32 : ne jamais payer deux fois ni inventer une conversion).
 */
/** Une notification signée reçue avec les clés en vigueur prouve la configuration. */
async function signedSinceKeys(ctx: Context, partnerId: string, credentials: readonly { updatedAt: Date }[]): Promise<boolean> {
  const since = new Date(Math.max(0, ...credentials.map((item) => item.updatedAt.getTime())));
  return (await ctx.db.webhookEvent.count({ where: { partnerId, signatureValid: true, receivedAt: { gte: since } } })) > 0;
}

function requireSenders(adapter: PartnerAdapter, settings: unknown, allowedIps: readonly string[]): void {
  const unsigned = adapter.unsignedFields?.(settingsOf(settings)) ?? [];
  if (unsigned.length === 0 || allowedIps.length > 0) return;
  throw conflict("SENDERS_REQUIRED", "La signature de ce partenaire ne protège pas tous les champs d'une notification : renseignez les adresses de ses serveurs d'envoi");
}

export async function createPartner(ctx: Context, input: z.output<typeof partnerSchema>, actor: Actor) {
  const adapter = ctx.partners.get(input.adapter);
  if (adapter.key === "internal") throw conflict("ADAPTER_RESERVED", "Cet adaptateur est réservé aux missions de Taskora");
  try {
    return await ctx.db.$transaction(async (tx) => {
      const { countries, categories, settings, ...data } = input;
      const partner = await tx.partner.create({
        data: {
          ...data,
          logoUrl: data.logoUrl || null,
          websiteUrl: data.websiteUrl || null,
          settings: settings,
          countries: { create: countries.filter(isKnownCountry).map((country) => ({ country })) },
          categories: { create: categories.map((categoryCode) => ({ categoryCode })) },
        },
      });
      await audit(tx, { actorId: actor.id, action: "partner.create", entity: "partner", entityId: partner.id, after: input, origin: actor });
      return partner;
    });
  } catch (error) {
    if (isUniqueViolation(error, "slug")) throw conflict("SLUG_TAKEN", "Cet identifiant de partenaire existe déjà");
    throw error;
  }
}

export async function updatePartner(ctx: Context, id: string, input: z.output<typeof partnerUpdateSchema>, actor: Actor): Promise<void> {
  const before = await ctx.db.partner.findUnique({ where: { id }, include: { countries: true, categories: true } });
  if (!before) throw notFound("Partenaire");
  if (before.status === "ACTIVE" && !before.internal) {
    requireSenders(ctx.partners.get(before.adapter), input.settings ?? before.settings, input.allowedIps ?? before.allowedIps);
  }
  await ctx.db.$transaction(async (tx) => {
    const { countries, categories, settings, ...data } = input;
    await tx.partner.update({
      where: { id },
      data: {
        ...data,
        logoUrl: data.logoUrl === undefined ? undefined : data.logoUrl || null,
        websiteUrl: data.websiteUrl === undefined ? undefined : data.websiteUrl || null,
        settings: settings === undefined ? undefined : (settings as Prisma.InputJsonValue),
        // Une nouvelle configuration s'applique dès la prochaine synchronisation.
        lastSyncAt: null,
      },
    });
    if (countries) {
      await tx.partnerCountry.deleteMany({ where: { partnerId: id } });
      await tx.partnerCountry.createMany({ data: countries.filter(isKnownCountry).map((country) => ({ partnerId: id, country })) });
    }
    if (categories) {
      await tx.partnerCategory.deleteMany({ where: { partnerId: id } });
      await tx.partnerCategory.createMany({ data: categories.map((categoryCode) => ({ partnerId: id, categoryCode })) });
    }
    await audit(tx, {
      actorId: actor.id,
      action: "partner.update",
      entity: "partner",
      entityId: id,
      before: { holdDays: before.holdDays, settings: before.settings, countries: before.countries.map((item) => item.country), categories: before.categories.map((item) => item.categoryCode) },
      after: input,
      origin: actor,
    });
  });
}

/** Les clés entrent, mais ne ressortent plus : seuls les quatre derniers caractères s'affichent. */
export async function setCredentials(ctx: Context, id: string, credentials: Record<string, string>, actor: Actor): Promise<void> {
  const partner = await ctx.db.partner.findUnique({ where: { id } });
  if (!partner) throw notFound("Partenaire");
  const known = new Map(ctx.partners.get(partner.adapter).credentials.map((field) => [field.key, field]));
  await ctx.db.$transaction(async (tx) => {
    for (const [key, value] of Object.entries(credentials)) {
      const field = known.get(key);
      if (!field) throw new DomainError("UNKNOWN_CREDENTIAL", `Clé « ${key} » inconnue pour cet adaptateur`, 422);
      const data = { valueEnc: ctx.cipher.encrypt(value), hint: field.secret ? value.slice(-4).padStart(8, "•") : value, updatedBy: actor.id };
      await tx.partnerCredential.upsert({ where: { partnerId_key: { partnerId: id, key } }, create: { partnerId: id, key, ...data }, update: data });
    }
    // De nouvelles clés annulent le test précédent et les notifications reçues avant.
    await tx.partner.update({ where: { id }, data: { connectionStatus: "UNKNOWN", connectionCheckedAt: null } });
    await audit(tx, { actorId: actor.id, action: "partner.credentials", entity: "partner", entityId: id, after: { keys: Object.keys(credentials) }, origin: actor });
  });
}

export async function setCompliance(ctx: Context, id: string, items: Record<string, { confirmed: boolean; note: string }>, actor: Actor): Promise<{ complete: boolean }> {
  const partner = await ctx.db.partner.findUnique({ where: { id } });
  if (!partner) throw notFound("Partenaire");
  const previous = partner.compliance as Record<string, { confirmed: boolean; note: string; by?: string; at?: string }>;
  const next: typeof previous = {};
  for (const item of COMPLIANCE_ITEMS) {
    const value = items[item] ?? previous[item] ?? { confirmed: false, note: "" };
    const unchanged = previous[item]?.confirmed === value.confirmed && previous[item]?.note === value.note;
    next[item] = unchanged ? previous[item] : { ...value, by: actor.id, at: ctx.now().toISOString() };
  }
  const complete = COMPLIANCE_ITEMS.every((item) => next[item]?.confirmed);
  await ctx.db.$transaction(async (tx) => {
    await tx.partner.update({
      where: { id },
      data: { compliance: next, complianceConfirmedAt: complete ? (partner.complianceConfirmedAt ?? ctx.now()) : null, complianceConfirmedBy: complete ? actor.id : null },
    });
    await audit(tx, { actorId: actor.id, action: "partner.compliance", entity: "partner", entityId: id, before: previous, after: next, origin: actor });
  });
  return { complete };
}

/**
 * L'activation exige trois choses : des clés complètes, une connexion vérifiée
 * et la liste de conformité du CDC 25. Sans elles, un partenaire peut être
 * testé par l'équipe, mais ses missions restent invisibles du public.
 */
export async function setPartnerStatus(ctx: Context, id: string, status: PartnerStatus, reason: string, actor: Actor): Promise<void> {
  const partner = await ctx.db.partner.findUnique({ where: { id }, include: { credentials: true } });
  if (!partner) throw notFound("Partenaire");
  if (status === "ACTIVE" && !partner.internal) {
    const adapter = ctx.partners.get(partner.adapter);
    const missing = adapter.credentials.filter((field) => field.required && !partner.credentials.some((item) => item.key === field.key));
    if (missing.length) throw conflict("PARTNER_INCOMPLETE", `Clés manquantes : ${missing.map((field) => field.labelFr).join(", ")}`);
    if (partner.connectionStatus === "UNKNOWN" && partner.connectionCheckedAt) {
      // Rien n'a pu être interrogé chez le partenaire : seule une notification
      // signée, reçue pendant les essais, prouve que la configuration est juste.
      if (!(await signedSinceKeys(ctx, id, partner.credentials))) throw conflict("PARTNER_UNTESTED", "Envoyez une notification de test depuis l'espace du partenaire, puis réessayez");
    } else if (partner.connectionStatus !== "OK") {
      throw conflict("PARTNER_UNTESTED", "Testez la connexion avant d'activer ce partenaire");
    }
    requireSenders(adapter, partner.settings, partner.allowedIps);
    if (!partner.complianceConfirmedAt && ctx.config.isProduction) {
      throw conflict("PARTNER_COMPLIANCE", "La liste de conformité doit être entièrement confirmée avant l'activation");
    }
  }
  await ctx.db.$transaction(async (tx) => {
    await tx.partner.update({ where: { id }, data: { status, lastSyncAt: status === "ACTIVE" ? null : undefined } });
    await audit(tx, { actorId: actor.id, action: "partner.status", entity: "partner", entityId: id, before: { status: partner.status }, after: { status }, reason, origin: actor });
  });
  if (status === "ACTIVE" || status === "TESTING") await ctx.queue.add("offers", "offers.sync", { partnerId: id });
}

export async function testPartner(ctx: Context, id: string): Promise<ConnectionTest> {
  const partner = await ctx.db.partner.findUnique({ where: { id } });
  if (!partner) throw notFound("Partenaire");
  let result: ConnectionTest;
  try {
    const { adapter, context } = await adapterContext(ctx, partner);
    result = await adapter.testConnection(context);
  } catch (error) {
    result = { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
  await ctx.db.partner.update({
    where: { id },
    data: {
      connectionStatus: !result.ok ? "FAILED" : result.verified === false ? "UNKNOWN" : "OK",
      connectionCheckedAt: ctx.now(),
      lastSyncError: result.ok ? undefined : result.detail.slice(0, 500),
    },
  });
  return result;
}

/** Contrôle périodique : prévient l'équipe au moment où une connexion tombe. */
export async function checkPartners(ctx: Context): Promise<{ checked: number; failing: number }> {
  const partners = await ctx.db.partner.findMany({ where: { status: { in: ["ACTIVE", "TESTING"] }, internal: false } });
  let failing = 0;
  for (const partner of partners) {
    const result = await testPartner(ctx, partner.id);
    if (result.ok) continue;
    failing += 1;
    if (partner.connectionStatus === "OK") await alertTeam(ctx, `Connexion perdue : ${partner.name}`, result.detail);
  }
  return { checked: partners.length, failing };
}

/** Fiche complète pour l'administration, sans aucun secret. */
export async function partnerDetail(ctx: Context, id: string) {
  const partner = await ctx.db.partner.findUnique({
    where: { id },
    include: {
      credentials: { select: { key: true, hint: true, updatedAt: true } },
      countries: true,
      categories: true,
      syncLogs: { orderBy: { startedAt: "desc" }, take: 12 },
      rules: { where: { active: true }, orderBy: { createdAt: "desc" } },
      settlements: { orderBy: { receivedAt: "desc" }, take: 12 },
    },
  });
  if (!partner) throw notFound("Partenaire");
  const adapter = ctx.partners.get(partner.adapter);
  const url = webhookUrl(ctx, partner.slug);
  const [offers, conversions, rewards, accounts, errors, signedTest] = await Promise.all([
    ctx.db.offer.count({ where: { partnerId: id, status: "ACTIVE", personal: false } }),
    ctx.db.conversion.groupBy({ by: ["status"], where: { partnerId: id }, _count: true }),
    ctx.db.reward.aggregate({ where: { partnerId: id, status: { in: ["PENDING", "UNDER_REVIEW", "AVAILABLE"] } }, _sum: { grossMicros: true, userMicros: true, commissionMicros: true, reserveMicros: true } }),
    ctx.db.ledgerAccount.findMany({ where: { partnerId: id }, select: { kind: true, balanceMicros: true } }),
    ctx.db.webhookEvent.findMany({ where: { partnerId: id, status: { in: ["FAILED", "REJECTED"] } }, orderBy: { receivedAt: "desc" }, take: 15, select: { id: true, status: true, lastError: true, receivedAt: true, attempts: true } }),
    signedSinceKeys(ctx, id, partner.credentials),
  ]);
  return {
    ...partner,
    adapterInfo: {
      key: adapter.key,
      name: adapter.name,
      documentation: adapter.documentation,
      documentationUrl: adapter.documentationUrl,
      capabilities: adapter.capabilities,
      credentials: adapter.credentials,
      settings: adapter.settings,
    },
    webhookUrl: url,
    callbackUrl: adapter.callbackTemplate(url, settingsOf(partner.settings)),
    unsignedFields: adapter.unsignedFields?.(settingsOf(partner.settings)) ?? [],
    signedTest,
    stats: {
      offers,
      conversions: Object.fromEntries(conversions.map((row) => [row.status, row._count])),
      grossMicros: rewards._sum.grossMicros ?? 0n,
      userMicros: rewards._sum.userMicros ?? 0n,
      commissionMicros: rewards._sum.commissionMicros ?? 0n,
      reserveMicros: rewards._sum.reserveMicros ?? 0n,
      unconfirmedMicros: accounts.find((account) => account.kind === "PARTNER_UNCONFIRMED")?.balanceMicros ?? 0n,
      receivableMicros: accounts.find((account) => account.kind === "PARTNER_RECEIVABLE")?.balanceMicros ?? 0n,
    },
    errors,
  };
}

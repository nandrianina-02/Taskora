import { CONTENT_SLUGS, type ContentSlug, type Locale } from "@taskora/shared";
import type { contentPageSchema, faqSchema, incidentSchema, z } from "@taskora/validation";
import { repriceOffers } from "../offers/sync.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { DomainError, notFound } from "../platform/errors.js";
import { SETTINGS, SETTING_KEYS, type SettingKey } from "../platform/settings.js";

// --- Réglages ---------------------------------------------------------------

export async function settingsView(ctx: Context) {
  // Pays et catégories au complet, fermés et masqués compris : les listes
  // publiques n'en montrent qu'une partie, l'administration doit tout voir.
  const [values, flags, history, countries, categories] = await Promise.all([
    ctx.settings.all(),
    ctx.db.featureFlag.findMany({ orderBy: { key: "asc" } }),
    ctx.db.settingHistory.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ctx.db.country.findMany({ orderBy: [{ enabled: "desc" }, { nameFr: "asc" }] }),
    ctx.db.offerCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }], include: { _count: { select: { offers: { where: { status: "ACTIVE" } } } } } }),
  ]);
  const people = await ctx.db.user.findMany({ where: { id: { in: history.map((row) => row.actorId ?? "").filter(Boolean) } }, select: { id: true, email: true } });
  return {
    settings: SETTING_KEYS.map((key) => {
      const definition = SETTINGS[key];
      return {
        key,
        value: values[key],
        fallback: definition.fallback,
        group: definition.group,
        kind: definition.kind,
        financial: definition.financial,
        choices: "choices" in definition ? definition.choices : undefined,
        labelFr: definition.labelFr,
        labelEn: definition.labelEn,
        helpFr: "helpFr" in definition ? definition.helpFr : undefined,
        helpEn: "helpEn" in definition ? definition.helpEn : undefined,
      };
    }),
    flags,
    history: history.map((row) => ({ ...row, actor: people.find((person) => person.id === row.actorId)?.email ?? null })),
    countries,
    categories: categories.map(({ _count, descriptionFr: _fr, descriptionEn: _en, ...category }) => ({ ...category, activeOffers: _count.offers })),
  };
}

export async function updateSettings(ctx: Context, input: { values: Record<string, unknown>; reason: string }, actor: Actor): Promise<{ changed: string[] }> {
  const financial = Object.keys(input.values).some((key) => key in SETTINGS && SETTINGS[key as SettingKey].financial);
  if (financial && !actor.permissions.has("settings.financial")) throw new DomainError("FORBIDDEN", "Ces réglages exigent la permission financière", 403);
  ctx.settings.invalidate();
  const changes = await ctx.db.$transaction(async (tx) => {
    const list = await ctx.settings.update(tx, input.values, actor.id, input.reason);
    if (list.length) await audit(tx, { actorId: actor.id, action: "settings.update", entity: "system_setting", before: Object.fromEntries(list.map((item) => [item.key, item.before])), after: Object.fromEntries(list.map((item) => [item.key, item.after])), reason: input.reason, origin: actor });
    return list;
  });
  ctx.settings.invalidate();
  if (changes.some((item) => item.key.startsWith("rewards."))) await repriceOffers(ctx);
  return { changed: changes.map((item) => item.key) };
}

export async function setFlag(ctx: Context, key: string, enabled: boolean, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const before = await tx.featureFlag.findUnique({ where: { key } });
    if (!before) throw notFound("Fonction");
    await tx.featureFlag.update({ where: { key }, data: { enabled } });
    await audit(tx, { actorId: actor.id, action: "flag.update", entity: "feature_flag", entityId: key, before: { enabled: before.enabled }, after: { enabled }, origin: actor });
  });
  ctx.settings.invalidate();
}

export async function updateCountry(ctx: Context, code: string, input: { enabled?: boolean; signupAllowed?: boolean; minAge?: number; notes?: string | null }, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const before = await tx.country.findUnique({ where: { code } });
    if (!before) throw notFound("Pays");
    const after = await tx.country.update({ where: { code }, data: input });
    await audit(tx, { actorId: actor.id, action: "country.update", entity: "country", entityId: code, before, after, origin: actor });
  });
}

export async function updateCategory(ctx: Context, code: string, input: { enabled?: boolean; sortOrder?: number }, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const before = await tx.offerCategory.findUnique({ where: { code } });
    if (!before) throw notFound("Catégorie");
    const after = await tx.offerCategory.update({ where: { code }, data: input });
    await audit(tx, { actorId: actor.id, action: "category.update", entity: "offer_category", entityId: code, before, after, origin: actor });
  });
}

// --- Contenus ---------------------------------------------------------------

export async function publishedPage(ctx: Context, slug: string, locale: Locale) {
  if (!CONTENT_SLUGS.includes(slug as ContentSlug)) throw notFound("Page");
  const page = await ctx.db.contentPage.findFirst({ where: { slug, locale, current: true }, orderBy: { version: "desc" }, select: { slug: true, locale: true, version: true, title: true, summary: true, body: true, publishedAt: true } });
  if (!page) throw notFound("Page");
  return { ...page, body: await fillLegal(ctx, page.body, locale) };
}

/** L'identité de l'exploitant est un réglage : la corriger ne doit pas créer une version juridique. */
async function fillLegal(ctx: Context, body: string, locale: Locale): Promise<string> {
  const missing = locale === "fr" ? "[à compléter par l'exploitant]" : "[to be completed by the operator]";
  const values: Record<string, string> = {
    legalName: await ctx.settings.get("platform.legalName"),
    legalAddress: await ctx.settings.get("platform.legalAddress"),
    legalRegistration: await ctx.settings.get("platform.legalRegistration"),
    contactEmail: (await ctx.settings.get("platform.contactEmail")) || (ctx.config.SUPPORT_EMAIL ?? ""),
  };
  return body.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => values[key] || missing);
}

/** Publier crée une version : le texte accepté par chaque membre reste consultable (CDC 21). */
export async function publishPage(ctx: Context, slug: string, locale: Locale, input: z.output<typeof contentPageSchema>, actor: Actor): Promise<{ version: number }> {
  if (!CONTENT_SLUGS.includes(slug as ContentSlug)) throw notFound("Page");
  return ctx.db.$transaction(async (tx) => {
    const last = await tx.contentPage.findFirst({ where: { slug, locale }, orderBy: { version: "desc" } });
    await tx.contentPage.updateMany({ where: { slug, locale, current: true }, data: { current: false } });
    const page = await tx.contentPage.create({ data: { slug, locale, version: (last?.version ?? 0) + 1, ...input, publishedBy: actor.id, publishedAt: ctx.now() } });
    await audit(tx, { actorId: actor.id, action: "content.publish", entity: "content_page", entityId: page.id, before: last ? { version: last.version } : undefined, after: { slug, locale, version: page.version }, origin: actor });
    return { version: page.version };
  });
}

export async function faqList(ctx: Context, locale: Locale) {
  const rows = await ctx.db.faqEntry.findMany({ where: { published: true }, orderBy: [{ topic: "asc" }, { sortOrder: "asc" }] });
  return rows.map((row) => ({ id: row.id, topic: row.topic, featured: row.featured, question: locale === "fr" ? row.questionFr : row.questionEn, answer: locale === "fr" ? row.answerFr : row.answerEn }));
}

export async function saveFaq(ctx: Context, id: string | null, input: z.output<typeof faqSchema>, actor: Actor): Promise<{ id: string }> {
  return ctx.db.$transaction(async (tx) => {
    if (id && !(await tx.faqEntry.count({ where: { id } }))) throw notFound("Question");
    const row = id ? await tx.faqEntry.update({ where: { id }, data: input }) : await tx.faqEntry.create({ data: input });
    await audit(tx, { actorId: actor.id, action: id ? "faq.update" : "faq.create", entity: "faq_entry", entityId: row.id, after: { questionFr: row.questionFr, published: row.published }, origin: actor });
    return { id: row.id };
  });
}

export async function removeFaq(ctx: Context, id: string, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const row = await tx.faqEntry.findUnique({ where: { id } });
    if (!row) throw notFound("Question");
    await tx.faqEntry.delete({ where: { id } });
    await audit(tx, { actorId: actor.id, action: "faq.delete", entity: "faq_entry", entityId: id, before: row, origin: actor });
  });
}

export async function saveIncident(ctx: Context, id: string | null, input: z.output<typeof incidentSchema>, actor: Actor): Promise<{ id: string }> {
  const { resolved, ...data } = input;
  return ctx.db.$transaction(async (tx) => {
    const before = id ? await tx.statusIncident.findUnique({ where: { id } }) : null;
    if (id && !before) throw notFound("Incident");
    const resolvedAt = resolved ? (before?.resolvedAt ?? ctx.now()) : null;
    const row = id ? await tx.statusIncident.update({ where: { id }, data: { ...data, resolvedAt } }) : await tx.statusIncident.create({ data: { ...data, resolvedAt, createdBy: actor.id } });
    await audit(tx, { actorId: actor.id, action: id ? "incident.update" : "incident.create", entity: "status_incident", entityId: row.id, after: row, origin: actor });
    return { id: row.id };
  });
}

/** Page de statut : mesures réelles d'abord, incidents rédigés par l'équipe ensuite. */
export async function statusPage(ctx: Context) {
  const now = ctx.now().getTime();
  const [database, incidents, maintenance, paused, webhooks, emails, partners, payouts] = await Promise.all([
    ctx.db.$queryRaw`SELECT 1`.then(() => true, () => false),
    ctx.db.statusIncident.findMany({ where: { OR: [{ resolvedAt: null }, { startedAt: { gte: new Date(now - 90 * 86_400_000) } }] }, orderBy: { startedAt: "desc" }, take: 30, omit: { createdBy: true } }),
    ctx.settings.get("platform.maintenance"),
    ctx.settings.get("withdrawals.paused"),
    ctx.db.webhookEvent.count({ where: { status: { in: ["RECEIVED", "FAILED"] }, receivedAt: { lt: new Date(now - 30 * 60_000), gte: new Date(now - 86_400_000) } } }),
    ctx.db.emailLog.count({ where: { status: { in: ["FAILED", "QUEUED"] }, createdAt: { gte: new Date(now - 6 * 3_600_000), lt: new Date(now - 15 * 60_000) } } }),
    ctx.db.partner.findMany({ where: { status: "ACTIVE", internal: false }, select: { connectionStatus: true } }),
    ctx.db.paymentTransaction.count({ where: { status: "UNKNOWN", createdAt: { lt: new Date(now - 6 * 3_600_000) } } }),
  ]);
  const down = partners.filter((partner) => partner.connectionStatus === "FAILED").length;
  const open = (component: string) => incidents.find((incident) => incident.component === component && !incident.resolvedAt)?.severity;
  const measured: Record<string, boolean> = { web: !maintenance, api: database, missions: down === 0, rewards: webhooks < 5, withdrawals: !paused && payouts === 0, notifications: emails < 10 };
  return {
    checkedAt: ctx.now(),
    components: Object.entries(measured).map(([component, ok]) => ({ component, state: open(component) ?? (component === "withdrawals" && paused ? "MAINTENANCE" : ok ? "OPERATIONAL" : "DEGRADED") })),
    incidents,
  };
}

// --- Témoignages ------------------------------------------------------------

/** Seul un membre réellement payé peut témoigner, et rien n'est publié sans relecture (CDC 3.1). */
export async function submitTestimonial(ctx: Context, userId: string, input: { body: string; displayName: string }): Promise<void> {
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await ctx.db.withdrawal.count({ where: { userId, status: "PAID" } }))) throw new DomainError("NOT_ELIGIBLE", "Un avis peut être déposé après un premier retrait payé", 403);
  if (await ctx.db.testimonial.count({ where: { userId } })) throw new DomainError("ALREADY_SENT", "Vous avez déjà laissé un avis", 409);
  await ctx.db.testimonial.create({ data: { userId, displayName: input.displayName, body: input.body, country: user.country } });
}

export async function moderateTestimonial(ctx: Context, id: string, approved: boolean, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const row = await tx.testimonial.findUnique({ where: { id } });
    if (!row) throw notFound("Témoignage");
    if (approved) await tx.testimonial.update({ where: { id }, data: { approved } });
    else await tx.testimonial.delete({ where: { id } });
    await audit(tx, { actorId: actor.id, action: approved ? "testimonial.approve" : "testimonial.remove", entity: "testimonial", entityId: id, before: row, origin: actor });
  });
}

export async function handleContact(ctx: Context, id: string, actor: Actor): Promise<void> {
  const done = await ctx.db.contactMessage.updateMany({ where: { id, handledAt: null }, data: { handledAt: ctx.now(), handledBy: actor.id } });
  if (done.count === 0) throw notFound("Message");
}

// --- Journaux et évènements -------------------------------------------------

interface Page {
  page: number;
  perPage: number;
}
const slice = (query: Page) => ({ skip: (query.page - 1) * query.perPage, take: query.perPage });

export async function listAudit(ctx: Context, query: Page & { entity?: string; entityId?: string; actorId?: string; action?: string }) {
  const where = { entity: query.entity, entityId: query.entityId, actorId: query.actorId, ...(query.action ? { action: { contains: query.action } } : {}) };
  const [rows, total] = await Promise.all([ctx.db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, ...slice(query) }), ctx.db.auditLog.count({ where })]);
  const people = await ctx.db.user.findMany({ where: { id: { in: rows.map((row) => row.actorId ?? "").filter(Boolean) } }, select: { id: true, email: true } });
  return { items: rows.map((row) => ({ ...row, actor: people.find((person) => person.id === row.actorId)?.email ?? null })), total, page: query.page, perPage: query.perPage };
}

export async function listAccessLog(ctx: Context, query: Page & { actorId?: string }) {
  const where = { actorId: query.actorId };
  const [rows, total] = await Promise.all([ctx.db.adminLog.findMany({ where, orderBy: { createdAt: "desc" }, ...slice(query) }), ctx.db.adminLog.count({ where })]);
  const people = await ctx.db.user.findMany({ where: { id: { in: rows.map((row) => row.actorId) } }, select: { id: true, email: true } });
  return { items: rows.map((row) => ({ ...row, actor: people.find((person) => person.id === row.actorId)?.email ?? null })), total, page: query.page, perPage: query.perPage };
}

export async function listWebhooks(ctx: Context, query: Page & { status?: string; source?: string }) {
  const where = { status: query.status as never, source: query.source };
  const [items, total] = await Promise.all([
    ctx.db.webhookEvent.findMany({ where, orderBy: { receivedAt: "desc" }, ...slice(query), omit: { headers: true, body: true } }),
    ctx.db.webhookEvent.count({ where }),
  ]);
  return { items: items.map((item) => ({ ...item, url: maskSecrets(item.url) })), total, page: query.page, perPage: query.perPage };
}

/** Une signature ou une clé dans l'adresse n'a pas à s'afficher dans l'administration. */
const maskSecrets = (url: string): string => url.replace(/((?:hash|sig|signature|verifier|secret|key|token)=)[^&]+/gi, "$1***");

export async function webhookFile(ctx: Context, id: string) {
  const event = await ctx.db.webhookEvent.findUnique({ where: { id }, include: { tries: { orderBy: { createdAt: "asc" } }, partner: { select: { name: true } } } });
  if (!event) throw notFound("Évènement");
  return { ...event, url: maskSecrets(event.url) };
}

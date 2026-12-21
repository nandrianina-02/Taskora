import { audit, type Actor, type Context } from "../platform/context.js";
import { DomainError, notFound } from "../platform/errors.js";
import { JOBS, runScheduled } from "../jobs/jobs.js";

/** Lectures simples de l'administration. Les écritures, elles, vivent dans leur module. */

export async function listPartners(ctx: Context) {
  const partners = await ctx.db.partner.findMany({
    orderBy: [{ internal: "desc" }, { name: "asc" }],
    select: { id: true, slug: true, adapter: true, name: true, status: true, connectionStatus: true, connectionCheckedAt: true, lastSyncAt: true, lastSyncError: true, holdDays: true, internal: true, complianceConfirmedAt: true, _count: { select: { offers: { where: { status: "ACTIVE" } } } } },
  });
  return partners.map(({ _count, ...partner }) => ({ ...partner, activeOffers: _count.offers }));
}

export async function listBlocks(ctx: Context) {
  return ctx.db.blockedEntity.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
}

export async function listCampaigns(ctx: Context) {
  return ctx.db.campaign.findMany({ orderBy: { startsAt: "desc" }, take: 200 });
}

export async function listRules(ctx: Context) {
  return ctx.db.rewardRule.findMany({ orderBy: [{ active: "desc" }, { createdAt: "desc" }], take: 300, include: { partner: { select: { name: true, slug: true } } } });
}

export async function listChannels(ctx: Context) {
  return ctx.db.payoutChannel.findMany({ orderBy: { sortOrder: "asc" } });
}

export async function listSettlements(ctx: Context) {
  return ctx.db.partnerSettlement.findMany({ orderBy: { receivedAt: "desc" }, take: 200, include: { partner: { select: { name: true, slug: true } } } });
}

export async function listReports(ctx: Context) {
  return ctx.db.reportFile.findMany({ orderBy: { createdAt: "desc" }, take: 200, omit: { fileKey: true } });
}

/** Les tâches déclarées dans le code, avec leur dernière exécution. */
export async function listJobs(ctx: Context) {
  const rows = await ctx.db.scheduledJob.findMany();
  const byName = new Map(rows.map((row) => [row.name, row]));
  return Object.entries(JOBS).map(([name, job]) => ({ name, queue: job.queue, cron: job.cron, descriptionFr: job.descriptionFr, descriptionEn: job.descriptionEn, state: byName.get(name) ?? null }));
}

export async function setJobEnabled(ctx: Context, name: string, enabled: boolean, actor: Actor): Promise<void> {
  if (!(name in JOBS)) throw notFound("Tâche");
  await ctx.db.$transaction(async (tx) => {
    const { count } = await tx.scheduledJob.updateMany({ where: { name }, data: { enabled } });
    if (count === 0) throw new DomainError("JOB_UNDECLARED", "Cette tâche n'a pas encore été déclarée par un worker", 409);
    await audit(tx, { actorId: actor.id, action: enabled ? "job.enable" : "job.disable", entity: "scheduled_job", entityId: name, after: { enabled }, origin: actor });
  });
}

/** Lancement manuel : tracé, car certaines tâches libèrent des gains ou relancent des paiements. */
export async function runJobManually(ctx: Context, name: string, input: Parameters<typeof runScheduled>[2], actor: Actor) {
  if (!(name in JOBS)) throw notFound("Tâche");
  await audit(ctx.db, { actorId: actor.id, action: "job.run", entity: "scheduled_job", entityId: name, after: input ?? {}, origin: actor });
  const definition = JOBS[name as keyof typeof JOBS];
  if ("workerOnly" in definition && definition.workerOnly) {
    // Le résultat arrive dans la table des tâches une fois le worker passé.
    await ctx.queue.add(definition.queue, "scheduled.run", { name, force: input?.force ?? false }, { jobId: `manual-${name}-${Date.now()}` });
    return { queued: true };
  }
  return runScheduled(ctx, name, input);
}

export async function listPageVersions(ctx: Context, slug: string) {
  return ctx.db.contentPage.findMany({ where: { slug }, orderBy: [{ locale: "asc" }, { version: "desc" }], select: { id: true, slug: true, locale: true, version: true, title: true, summary: true, body: true, current: true, publishedAt: true, publishedBy: true } });
}

/** La FAQ complète, brouillons compris, pour l'édition (CDC 15.2). */
export async function listFaqAdmin(ctx: Context) {
  return ctx.db.faqEntry.findMany({ orderBy: [{ topic: "asc" }, { sortOrder: "asc" }] });
}

export async function listIncidents(ctx: Context) {
  return ctx.db.statusIncident.findMany({ orderBy: { startedAt: "desc" }, take: 200 });
}

export async function listContacts(ctx: Context, query: { page: number; perPage: number; handled?: boolean }) {
  const where = query.handled === undefined ? {} : { handledAt: query.handled ? { not: null } : null };
  const [items, total] = await Promise.all([
    ctx.db.contactMessage.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage, omit: { ipHash: true } }),
    ctx.db.contactMessage.count({ where }),
  ]);
  return { items, total, page: query.page, perPage: query.perPage };
}

export async function listTestimonials(ctx: Context, approved?: boolean) {
  return ctx.db.testimonial.findMany({ where: approved === undefined ? {} : { approved }, orderBy: { createdAt: "desc" }, take: 200 });
}

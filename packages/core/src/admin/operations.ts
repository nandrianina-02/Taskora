import type { ConversionStatus, FraudStatus, OfferStatus, PaymentStatus, Prisma, RiskLevel, WithdrawalStatus } from "@taskora/database";
import { maskDestination, type DestinationType } from "@taskora/shared";
import { audit, type Actor, type Context } from "../platform/context.js";
import { notFound } from "../platform/errors.js";

interface Page {
  page: number;
  perPage: number;
}
const slice = (query: Page) => ({ skip: (query.page - 1) * query.perPage, take: query.perPage });
const paged = <T>(items: T[], total: number, query: Page) => ({ items, total, page: query.page, perPage: query.perPage });
const PERSON = { select: { id: true, email: true, country: true, riskLevel: true, profile: { select: { firstName: true, lastName: true } } } } as const;

// --- Missions ---------------------------------------------------------------

export async function listAdminOffers(ctx: Context, query: Page & { q?: string; status?: OfferStatus; partnerId?: string; category?: string }) {
  const where: Prisma.OfferWhereInput = {
    personal: false,
    status: query.status,
    partnerId: query.partnerId,
    categoryCode: query.category,
    ...(query.q ? { OR: [{ title: { contains: query.q, mode: "insensitive" } }, { externalId: query.q }] } : {}),
  };
  const [rows, total] = await Promise.all([
    ctx.db.offer.findMany({ where, orderBy: [{ featured: "desc" }, { updatedAt: "desc" }], ...slice(query), include: { partner: { select: { name: true, slug: true, internal: true } }, manualTask: { select: { id: true, maxPlaces: true, placesTaken: true, validation: true } } } }),
    ctx.db.offer.count({ where }),
  ]);
  return paged(rows, total, query);
}

export async function updateOffer(ctx: Context, id: string, input: { status?: "ACTIVE" | "PAUSED"; featured?: boolean; categoryCode?: string }, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const before = await tx.offer.findUnique({ where: { id } });
    if (!before) throw notFound("Mission");
    await tx.offer.update({ where: { id }, data: input });
    await audit(tx, { actorId: actor.id, action: "offer.update", entity: "offer", entityId: id, before: { status: before.status, featured: before.featured, categoryCode: before.categoryCode }, after: input, origin: actor });
  });
}

export async function listTasks(ctx: Context, query: Page) {
  const [rows, total] = await Promise.all([
    ctx.db.manualTask.findMany({ orderBy: { createdAt: "desc" }, ...slice(query), include: { offer: true, _count: { select: { submissions: { where: { status: { in: ["SUBMITTED", "CONTESTED"] } } } } } } }),
    ctx.db.manualTask.count(),
  ]);
  return paged(rows.map(({ _count, ...task }) => ({ ...task, waiting: _count.submissions })), total, query);
}

export async function readTask(ctx: Context, id: string) {
  const task = await ctx.db.manualTask.findUnique({ where: { id }, include: { offer: true } });
  if (!task) throw notFound("Micro-tâche");
  return task;
}

export async function listSubmissions(ctx: Context, query: Page & { status?: "SUBMITTED" | "APPROVED" | "REJECTED" | "CONTESTED"; taskId?: string }) {
  const where = { status: query.status, taskId: query.taskId };
  const [rows, total] = await Promise.all([
    ctx.db.manualSubmission.findMany({ where, orderBy: { createdAt: "asc" }, ...slice(query), include: { user: PERSON, task: { select: { id: true, fields: true, reviewHours: true, instructions: true, offer: { select: { title: true, rewardMicros: true } } } } } }),
    ctx.db.manualSubmission.count({ where }),
  ]);
  const files = await ctx.db.storedFile.findMany({ where: { id: { in: rows.flatMap((row) => row.fileIds) } }, select: { id: true, name: true, mime: true, size: true } });
  return paged(rows.map((row) => ({ ...row, files: files.filter((file) => row.fileIds.includes(file.id)) })), total, query);
}

// --- Conversions ------------------------------------------------------------

export async function listAdminConversions(ctx: Context, query: Page & { q?: string; status?: ConversionStatus; partnerId?: string; review?: boolean }) {
  const where: Prisma.ConversionWhereInput = {
    status: query.status,
    partnerId: query.partnerId,
    ...(query.review ? { reward: { status: "UNDER_REVIEW" } } : {}),
    ...(query.q ? { OR: [{ reference: { contains: query.q, mode: "insensitive" } }, { externalId: { contains: query.q } }, { user: { email: { contains: query.q, mode: "insensitive" } } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    ctx.db.conversion.findMany({ where, orderBy: { createdAt: "desc" }, ...slice(query), include: { user: PERSON, partner: { select: { name: true, slug: true } }, reward: true } }),
    ctx.db.conversion.count({ where }),
  ]);
  return paged(rows, total, query);
}

export async function conversionFile(ctx: Context, id: string) {
  const conversion = await ctx.db.conversion.findUnique({
    where: { id },
    include: { user: PERSON, partner: { select: { id: true, name: true, slug: true, holdDays: true } }, offer: { select: { id: true, title: true, estimatedMinutes: true } }, click: true, reward: { include: { reversals: true, campaign: { select: { code: true } } } }, events: { orderBy: { createdAt: "asc" } }, disputes: true },
  });
  if (!conversion) throw notFound("Conversion");
  const [webhooks, alerts, operations] = await Promise.all([
    ctx.db.webhookEvent.findMany({ where: { conversionId: id }, orderBy: { receivedAt: "asc" }, select: { id: true, receivedAt: true, status: true, signatureValid: true, duplicates: true, attempts: true, lastError: true } }),
    ctx.db.fraudEvent.findMany({ where: { conversionId: id } }),
    conversion.reward ? ctx.db.ledgerTransaction.findMany({ where: { rewardId: conversion.reward.id }, orderBy: { createdAt: "asc" }, include: { entries: { include: { account: { select: { code: true, kind: true } } } } } }) : [],
  ]);
  return { ...conversion, webhooks, alerts, operations };
}

// --- Retraits ---------------------------------------------------------------

export async function listAdminWithdrawals(ctx: Context, query: Page & { q?: string; status?: WithdrawalStatus; channel?: string; payment?: PaymentStatus }) {
  const where: Prisma.WithdrawalWhereInput = {
    status: query.status,
    channelCode: query.channel,
    ...(query.payment ? { payments: { some: { status: query.payment } } } : {}),
    ...(query.q ? { OR: [{ reference: { contains: query.q, mode: "insensitive" } }, { user: { email: { contains: query.q, mode: "insensitive" } } }, { holderName: { contains: query.q, mode: "insensitive" } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    ctx.db.withdrawal.findMany({ where, omit: { destinationEnc: true }, orderBy: { createdAt: query.status === "PAID" ? "desc" : "asc" }, ...slice(query), include: { user: PERSON, channel: { select: { nameFr: true, nameEn: true, mode: true, provider: true } } } }),
    ctx.db.withdrawal.count({ where }),
  ]);
  return paged(rows, total, query);
}

export async function withdrawalFile(ctx: Context, id: string) {
  const row = await ctx.db.withdrawal.findUnique({
    where: { id },
    omit: { destinationEnc: true },
    include: { user: { select: { ...PERSON.select, createdAt: true, status: true } }, channel: true, exchangeRate: true, method: { select: { createdAt: true, usableFrom: true, verifiedAt: true } }, events: { orderBy: { createdAt: "asc" } }, payments: { orderBy: { attempt: "asc" } } },
  });
  if (!row) throw notFound("Retrait");
  const [previous, alerts, sources] = await Promise.all([
    ctx.db.withdrawal.groupBy({ by: ["status"], where: { userId: row.userId, id: { not: id } }, _count: true, _sum: { amountMicros: true } }),
    ctx.db.fraudEvent.findMany({ where: { userId: row.userId, status: { in: ["OPEN", "REVIEWING"] } }, orderBy: { createdAt: "desc" } }),
    // D'où viennent les fonds demandés : ce que l'examinateur doit pouvoir juger.
    ctx.db.$queryRaw<Array<{ partner: string; total: bigint; count: number }>>`
      SELECT p.name AS partner, SUM(r."userMicros" + r."bonusMicros")::bigint AS total, COUNT(*)::int AS count
      FROM rewards r JOIN partners p ON p.id = r."partnerId" WHERE r."userId" = ${row.userId} AND r.status = 'AVAILABLE' GROUP BY p.name ORDER BY 2 DESC`,
  ]);
  return { ...row, previous: previous.map((item) => ({ status: item.status, count: item._count, totalMicros: item._sum.amountMicros ?? 0n })), alerts, sources: sources.map((item) => ({ ...item, total: BigInt(item.total) })) };
}

/**
 * Coordonnées complètes, nécessaires à un virement manuel. Chaque lecture est
 * journalisée : c'est la seule porte vers un numéro en clair.
 */
export async function revealDestination(ctx: Context, id: string, actor: Actor): Promise<{ destination: string; holderName: string }> {
  const row = await ctx.db.withdrawal.findUnique({ where: { id }, include: { channel: { select: { destinationType: true } } } });
  if (!row) throw notFound("Retrait");
  const destination = ctx.cipher.decrypt(row.destinationEnc);
  await audit(ctx.db, { actorId: actor.id, action: "withdrawal.reveal", entity: "withdrawal", entityId: id, after: { mask: maskDestination(row.channel.destinationType as DestinationType, destination) }, origin: actor });
  return { destination, holderName: row.holderName };
}

// --- Finances et fraude -----------------------------------------------------

export async function listAdjustments(ctx: Context, query: Page & { status?: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" }) {
  const where = { status: query.status };
  const [rows, total] = await Promise.all([ctx.db.financialAdjustment.findMany({ where, orderBy: { createdAt: "desc" }, ...slice(query), include: { user: PERSON } }), ctx.db.financialAdjustment.count({ where })]);
  const people = await ctx.db.user.findMany({ where: { id: { in: rows.flatMap((row) => [row.requestedBy, row.decidedBy ?? ""]).filter(Boolean) } }, select: { id: true, email: true } });
  const email = (id: string | null) => people.find((person) => person.id === id)?.email ?? null;
  return paged(rows.map((row) => ({ ...row, requestedByEmail: email(row.requestedBy), decidedByEmail: email(row.decidedBy) })), total, query);
}

export async function listLedger(ctx: Context, query: Page & { q?: string; type?: string }) {
  const where: Prisma.LedgerTransactionWhereInput = { type: query.type as never, ...(query.q ? { OR: [{ reference: { contains: query.q, mode: "insensitive" } }, { userId: query.q }, { description: { contains: query.q, mode: "insensitive" } }] } : {}) };
  const [rows, total] = await Promise.all([
    ctx.db.ledgerTransaction.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], ...slice(query), include: { entries: { include: { account: { select: { code: true, kind: true } } } } } }),
    ctx.db.ledgerTransaction.count({ where }),
  ]);
  return paged(rows, total, query);
}

export async function listFraud(ctx: Context, query: Page & { status?: FraudStatus; level?: RiskLevel }) {
  const where = { status: query.status, level: query.level };
  const [rows, total] = await Promise.all([ctx.db.fraudEvent.findMany({ where, orderBy: [{ level: "desc" }, { createdAt: "desc" }], ...slice(query), include: { user: PERSON } }), ctx.db.fraudEvent.count({ where })]);
  return paged(rows, total, query);
}

export async function saveBlock(ctx: Context, input: { type: string; value: string; reason: string; expiresAt?: string }, actor: Actor): Promise<void> {
  const value = input.type === "EMAIL" || input.type === "EMAIL_DOMAIN" ? input.value.toLowerCase() : input.type === "COUNTRY" ? input.value.toUpperCase() : input.value;
  const data = { reason: input.reason, expiresAt: input.expiresAt ? new Date(input.expiresAt) : null, createdBy: actor.id };
  await ctx.db.$transaction(async (tx) => {
    const row = await tx.blockedEntity.upsert({ where: { type_value: { type: input.type, value } }, create: { type: input.type, value, ...data }, update: data });
    await audit(tx, { actorId: actor.id, action: "block.save", entity: "blocked_entity", entityId: row.id, after: { type: input.type, value }, reason: input.reason, origin: actor });
  });
}

export async function removeBlock(ctx: Context, id: string, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const row = await tx.blockedEntity.findUnique({ where: { id } });
    if (!row) throw notFound("Blocage");
    await tx.blockedEntity.delete({ where: { id } });
    await audit(tx, { actorId: actor.id, action: "block.remove", entity: "blocked_entity", entityId: id, before: { type: row.type, value: row.value }, origin: actor });
  });
}

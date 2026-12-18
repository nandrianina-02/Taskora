import type { Prisma, SupportTicket, TicketPriority, TicketStatus } from "@taskora/database";
import type { contactSchema, ticketSchema, z } from "@taskora/validation";
import { verifyCaptcha } from "../auth/auth.js";
import { audit, type Actor, type Context, type Origin } from "../platform/context.js";
import { reference } from "../platform/crypto.js";
import { conflict, DomainError, notFound } from "../platform/errors.js";
import { enforceLimit } from "../platform/store.js";
import { notify, queueEmail } from "./notify.js";

/** Un retrait ou un compte bloqué attend moins qu'une question générale. */
const PRIORITY: Record<string, TicketPriority> = { WITHDRAWAL: "HIGH", ACCOUNT: "HIGH", VERIFICATION: "NORMAL" };

export async function assertOwnedFiles(ctx: Context, userId: string, fileIds: string[], purpose: string): Promise<void> {
  if (fileIds.length === 0) return;
  const owned = await ctx.db.storedFile.count({ where: { id: { in: fileIds }, ownerId: userId, purpose } });
  if (owned !== new Set(fileIds).size) throw new DomainError("FILE_UNKNOWN", "Pièce jointe introuvable", 422);
}

export async function createTicket(ctx: Context, userId: string, input: z.output<typeof ticketSchema>): Promise<SupportTicket> {
  await enforceLimit(ctx.store, "ticket", userId, 10, 86_400);
  await assertOwnedFiles(ctx, userId, input.fileIds, "support");
  if (input.conversionId && !(await ctx.db.conversion.count({ where: { id: input.conversionId, userId } }))) throw notFound("Conversion");
  if (input.withdrawalId && !(await ctx.db.withdrawal.count({ where: { id: input.withdrawalId, userId } }))) throw notFound("Retrait");
  return ctx.db.supportTicket.create({
    data: {
      reference: reference("SUP"),
      userId,
      category: input.category,
      subject: input.subject,
      priority: PRIORITY[input.category] ?? "NORMAL",
      conversionId: input.conversionId,
      withdrawalId: input.withdrawalId,
      lastMessageAt: ctx.now(),
      messages: { create: { authorId: userId, body: input.message, fileIds: input.fileIds } },
    },
  });
}

const TICKET_FIELDS = { id: true, reference: true, category: true, subject: true, priority: true, status: true, lastMessageAt: true, createdAt: true, closedAt: true } as const;

export async function listTickets(ctx: Context, userId: string, query: { page: number; perPage: number }) {
  const where = { userId };
  const [items, total] = await Promise.all([
    ctx.db.supportTicket.findMany({ where, select: TICKET_FIELDS, orderBy: { lastMessageAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage }),
    ctx.db.supportTicket.count({ where }),
  ]);
  return { items, total, page: query.page, perPage: query.perPage };
}

const fileNames = async (ctx: Context, ids: string[]) =>
  new Map((ids.length ? await ctx.db.storedFile.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, mime: true, size: true } }) : []).map((file) => [file.id, file]));

async function conversation(ctx: Context, ticketId: string, options: { staff: boolean }) {
  const messages = await ctx.db.supportMessage.findMany({
    where: { ticketId, ...(options.staff ? {} : { internal: false }) },
    orderBy: { createdAt: "asc" },
    include: { author: { select: { profile: { select: { firstName: true, lastName: true } } } } },
  });
  const files = await fileNames(ctx, messages.flatMap((message) => message.fileIds));
  return messages.map((message) => ({
    id: message.id,
    fromStaff: message.fromStaff,
    internal: message.internal,
    // Un membre de l'équipe signe de son prénom : son nom complet ne sort pas.
    author: options.staff ? `${message.author.profile?.firstName ?? ""} ${message.author.profile?.lastName ?? ""}`.trim() : (message.author.profile?.firstName ?? ""),
    body: message.body,
    files: message.fileIds.map((id) => files.get(id)).filter((file) => file !== undefined),
    createdAt: message.createdAt,
  }));
}

export async function readTicket(ctx: Context, userId: string, id: string) {
  const ticket = await ctx.db.supportTicket.findFirst({ where: { id, userId }, select: { ...TICKET_FIELDS, conversionId: true, withdrawalId: true } });
  if (!ticket) throw notFound("Demande");
  return { ...ticket, messages: await conversation(ctx, id, { staff: false }) };
}

export async function replyTicket(ctx: Context, userId: string, id: string, input: { message: string; fileIds: string[] }): Promise<void> {
  await enforceLimit(ctx.store, "ticket-message", userId, 40, 3600);
  const ticket = await ctx.db.supportTicket.findFirst({ where: { id, userId } });
  if (!ticket) throw notFound("Demande");
  if (ticket.status === "CLOSED") throw conflict("TICKET_CLOSED", "Cette demande est close, ouvrez-en une nouvelle");
  await assertOwnedFiles(ctx, userId, input.fileIds, "support");
  await ctx.db.$transaction([
    ctx.db.supportMessage.create({ data: { ticketId: id, authorId: userId, body: input.message, fileIds: input.fileIds } }),
    ctx.db.supportTicket.update({ where: { id }, data: { status: "WAITING_AGENT", lastMessageAt: ctx.now() } }),
  ]);
}

export async function closeTicket(ctx: Context, userId: string, id: string): Promise<void> {
  const closed = await ctx.db.supportTicket.updateMany({ where: { id, userId, status: { not: "CLOSED" } }, data: { status: "CLOSED", closedAt: ctx.now() } });
  if (closed.count === 0) throw notFound("Demande");
}

// --- Équipe -----------------------------------------------------------------

export async function staffTickets(ctx: Context, query: { page: number; perPage: number; status?: TicketStatus; category?: string; agentId?: string; q?: string }) {
  const where: Prisma.SupportTicketWhereInput = {
    status: query.status,
    category: query.category,
    agentId: query.agentId,
    ...(query.q ? { OR: [{ reference: { contains: query.q, mode: "insensitive" } }, { subject: { contains: query.q, mode: "insensitive" } }, { user: { email: { contains: query.q, mode: "insensitive" } } }] } : {}),
  };
  const [items, total] = await Promise.all([
    ctx.db.supportTicket.findMany({
      where,
      orderBy: [{ priority: "desc" }, { lastMessageAt: "asc" }],
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
      select: { ...TICKET_FIELDS, escalatedAt: true, user: { select: { id: true, email: true, country: true, profile: { select: { firstName: true, lastName: true } } } }, agent: { select: { id: true, profile: { select: { firstName: true } } } } },
    }),
    ctx.db.supportTicket.count({ where }),
  ]);
  return { items, total, page: query.page, perPage: query.perPage };
}

export async function staffTicket(ctx: Context, id: string) {
  const ticket = await ctx.db.supportTicket.findUnique({
    where: { id },
    include: { user: { select: { id: true, email: true, country: true, locale: true, status: true, riskLevel: true, createdAt: true, profile: { select: { firstName: true, lastName: true } } } }, agent: { select: { id: true, profile: { select: { firstName: true } } } } },
  });
  if (!ticket) throw notFound("Demande");
  return { ...ticket, messages: await conversation(ctx, id, { staff: true }) };
}

export async function staffReply(ctx: Context, id: string, input: { message: string; fileIds: string[]; internal: boolean }, actor: Actor): Promise<void> {
  const ticket = await ctx.db.supportTicket.findUnique({ where: { id } });
  if (!ticket) throw notFound("Demande");
  await assertOwnedFiles(ctx, actor.id, input.fileIds, "support");
  await ctx.db.$transaction(async (tx) => {
    await tx.supportMessage.create({ data: { ticketId: id, authorId: actor.id, fromStaff: true, internal: input.internal, body: input.message, fileIds: input.fileIds } });
    await tx.supportTicket.update({
      where: { id },
      data: { agentId: ticket.agentId ?? actor.id, ...(input.internal ? {} : { status: "WAITING_USER", lastMessageAt: ctx.now(), closedAt: null }) },
    });
  });
  if (!input.internal) await notify(ctx, { userId: ticket.userId, type: "SUPPORT_REPLY", params: { reference: ticket.reference, subject: ticket.subject }, link: `/app/support/${id}` });
}

export async function updateTicket(ctx: Context, id: string, input: { status?: TicketStatus; priority?: TicketPriority; agentId?: string | null; escalate?: boolean }, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.findUnique({ where: { id } });
    if (!ticket) throw notFound("Demande");
    if (input.agentId) {
      const staff = await tx.userRole.count({ where: { userId: input.agentId, roleCode: { not: "USER" } } });
      if (!staff) throw new DomainError("NOT_STAFF", "Cette personne ne fait pas partie de l'équipe", 422);
    }
    const closed = input.status === "CLOSED" || input.status === "RESOLVED";
    await tx.supportTicket.update({
      where: { id },
      data: {
        status: input.status,
        agentId: input.agentId,
        // Une demande remontée aux administrateurs passe devant les autres.
        priority: input.escalate ? "URGENT" : input.priority,
        escalatedAt: input.escalate ? ctx.now() : undefined,
        closedAt: input.status ? (closed ? ctx.now() : null) : undefined,
      },
    });
    await audit(tx, { actorId: actor.id, action: input.escalate ? "ticket.escalate" : "ticket.update", entity: "support_ticket", entityId: id, before: { status: ticket.status, priority: ticket.priority, agentId: ticket.agentId }, after: input, origin: actor });
  });
}

/** Une demande sans réponse du membre depuis quatorze jours se referme seule. */
export async function closeStaleTickets(ctx: Context): Promise<{ closed: number }> {
  const before = new Date(ctx.now().getTime() - 14 * 86_400_000);
  const { count } = await ctx.db.supportTicket.updateMany({ where: { status: { in: ["WAITING_USER", "RESOLVED"] }, lastMessageAt: { lt: before } }, data: { status: "CLOSED", closedAt: ctx.now() } });
  return { closed: count };
}

// --- Contact public ---------------------------------------------------------

export async function receiveContact(ctx: Context, input: z.output<typeof contactSchema>, locale: string, origin: Origin): Promise<void> {
  if (input.website) return;
  await enforceLimit(ctx.store, "contact", origin.ip ?? "?", 5, 3600);
  await verifyCaptcha(ctx, input.captchaToken, origin.ip);
  await ctx.db.contactMessage.create({ data: { name: input.name, email: input.email, topic: input.topic, message: input.message, ipHash: origin.ip ? ctx.cipher.fingerprint("ip", origin.ip) : null } });
  await queueEmail(ctx, { to: input.email, locale, template: "CONTACT_RECEIVED", params: {} });
}

import type { Prisma, UserStatus } from "@taskora/database";
import { PERMISSION_CODES, SENSITIVE_PERMISSIONS, type Permission } from "@taskora/shared";
import type { adminUsersQuery, roleDefinitionSchema, z } from "@taskora/validation";
import { revokeSessions } from "../auth/auth.js";
import { notify } from "../communication/notify.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { conflict, DomainError, notFound } from "../platform/errors.js";
import { verificationLevel } from "../users/profile.js";
import { walletSummary } from "../wallet/views.js";

export async function listUsers(ctx: Context, query: z.output<typeof adminUsersQuery>) {
  const text = query.q ? { contains: query.q, mode: "insensitive" as const } : undefined;
  const where: Prisma.UserWhereInput = {
    status: query.status,
    country: query.country,
    riskLevel: query.risk,
    ...(query.role ? { roles: { some: { roleCode: query.role } } } : {}),
    ...(text ? { OR: [{ id: query.q }, { email: text }, { profile: { firstName: text } }, { profile: { lastName: text } }, { profile: { phone: text } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    ctx.db.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
      select: { id: true, email: true, emailVerifiedAt: true, status: true, country: true, riskLevel: true, riskScore: true, createdAt: true, lastLoginAt: true, profile: { select: { firstName: true, lastName: true } }, roles: { select: { roleCode: true } }, ledgerAccounts: { where: { kind: "USER_AVAILABLE" }, select: { balanceMicros: true } }, _count: { select: { conversions: true, withdrawals: true } } },
    }),
    ctx.db.user.count({ where }),
  ]);
  return {
    items: rows.map(({ ledgerAccounts, roles, ...row }) => ({ ...row, roles: roles.map((role) => role.roleCode), availableMicros: ledgerAccounts[0]?.balanceMicros ?? 0n })),
    total,
    page: query.page,
    perPage: query.perPage,
  };
}

/** Fiche d'un membre. Les données financières ne sont jointes que si l'agent y a droit. */
export async function userFile(ctx: Context, id: string, actor: Actor) {
  const user = await ctx.db.user.findUnique({
    where: { id },
    omit: { passwordHash: true, mfaSecretEnc: true, mfaRecoveryHashes: true, googleId: true },
    include: {
      profile: true,
      roles: { select: { roleCode: true, grantedAt: true } },
      devices: { orderBy: { lastSeenAt: "desc" }, take: 20, select: { id: true, label: true, lastCountry: true, firstSeenAt: true, lastSeenAt: true, blockedAt: true } },
      verifications: { orderBy: { createdAt: "desc" }, take: 20 },
      notes: { orderBy: { createdAt: "desc" }, include: { author: { select: { email: true } } } },
      referredBy: { select: { status: true, referrer: { select: { id: true, email: true } } } },
    },
  });
  if (!user) throw notFound("Utilisateur");
  const finance = actor.permissions.has("wallets.read");
  const fraud = actor.permissions.has("fraud.read");
  const [level, wallet, conversions, withdrawals, methods, fraudEvents, assessments, security, tickets, disputes, adjustments] = await Promise.all([
    ctx.db.user.findUniqueOrThrow({ where: { id } }).then((row) => verificationLevel(ctx.db, row)),
    finance ? walletSummary(ctx, id) : null,
    ctx.db.conversion.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 15, include: { partner: { select: { name: true } }, reward: { select: { userMicros: true, status: true } } } }),
    ctx.db.withdrawal.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, reference: true, status: true, amountMicros: true, channelCode: true, destinationMask: true, createdAt: true } }),
    ctx.db.withdrawalMethod.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, select: { id: true, channelCode: true, destinationMask: true, holderName: true, isPrimary: true, archivedAt: true, createdAt: true } }),
    fraud ? ctx.db.fraudEvent.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20 }) : [],
    fraud ? ctx.db.riskAssessment.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 5 }) : [],
    ctx.db.securityEvent.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 25 }),
    ctx.db.supportTicket.findMany({ where: { userId: id }, orderBy: { lastMessageAt: "desc" }, take: 10, select: { id: true, reference: true, subject: true, status: true, lastMessageAt: true } }),
    ctx.db.dispute.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, reference: true, subject: true, status: true, createdAt: true } }),
    finance ? ctx.db.financialAdjustment.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 10 }) : [],
  ]);
  const { roles, notes, ...rest } = user;
  return {
    ...rest,
    level,
    roles: roles.map((role) => role.roleCode),
    notes: notes.map((note) => ({ id: note.id, body: note.body, author: note.author.email, createdAt: note.createdAt })),
    wallet,
    conversions,
    withdrawals,
    methods,
    fraudEvents,
    assessments,
    security,
    tickets,
    disputes,
    adjustments,
  };
}

/**
 * Suspension, limitation ou bannissement (CDC 12.4). Le motif est transmis à
 * la personne, qui garde toujours une voie de contestation (CDC 32).
 */
export async function setUserStatus(ctx: Context, id: string, input: { status: "ACTIVE" | "LIMITED" | "SUSPENDED" | "BANNED"; reason: string; until?: string }, actor: Actor): Promise<void> {
  if (id === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas modifier votre propre compte", 403);
  if (input.status === "SUSPENDED" && !input.until) throw new DomainError("UNTIL_REQUIRED", "Une suspension a une date de fin", 422, { field: "until" });
  const target = await ctx.db.user.findUnique({ where: { id }, include: { roles: true } });
  if (!target || target.status === "DELETED") throw notFound("Utilisateur");
  if (target.roles.some((role) => role.roleCode !== "USER") && !actor.permissions.has("roles.manage")) throw new DomainError("FORBIDDEN", "Seul un administrateur peut agir sur un membre de l'équipe", 403);
  const status: UserStatus = input.status === "ACTIVE" && !target.emailVerifiedAt ? "PENDING" : input.status;
  await ctx.db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { status, statusReason: input.status === "ACTIVE" ? null : input.reason, suspendedUntil: input.status === "SUSPENDED" ? new Date(input.until!) : null } });
    // Le portefeuille d'un compte suspendu est gelé, jamais vidé.
    const frozen = input.status === "SUSPENDED" || input.status === "BANNED";
    await tx.wallet.updateMany({ where: { userId: id }, data: { status: frozen ? "FROZEN" : "ACTIVE", frozenReason: frozen ? input.reason : null } });
    await audit(tx, { actorId: actor.id, action: "user.status", entity: "user", entityId: id, before: { status: target.status }, after: { status, until: input.until }, reason: input.reason, origin: actor });
  });
  if (input.status === "BANNED") await revokeSessions(ctx, id, { reason: "BANNED" });
  // Un compte fermé n'a plus de session : sa contestation passe par la page Contact, publique.
  await notify(ctx, { userId: id, type: "ACCOUNT_STATUS", params: { status: input.status, reason: input.reason }, link: input.status === "BANNED" ? "/contact" : "/app/disputes" });
}

export async function addNote(ctx: Context, userId: string, body: string, actor: Actor): Promise<void> {
  if (!(await ctx.db.user.count({ where: { id: userId } }))) throw notFound("Utilisateur");
  await ctx.db.$transaction(async (tx) => {
    const note = await tx.userNote.create({ data: { userId, authorId: actor.id, body } });
    // Le texte reste dans la note : le journal garde qui a écrit, quand et sur qui.
    await audit(tx, { actorId: actor.id, action: "user.note", entity: "user", entityId: userId, after: { noteId: note.id }, origin: actor });
  });
}

/** Changement de pays instruit par l'équipe, après échange avec le membre. */
export async function changeCountry(ctx: Context, userId: string, input: { country: string; reason: string }, actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    const [user, country] = await Promise.all([tx.user.findUnique({ where: { id: userId } }), tx.country.findUnique({ where: { code: input.country } })]);
    if (!user) throw notFound("Utilisateur");
    if (!country?.signupAllowed) throw new DomainError("COUNTRY_REFUSED", "Ce pays n'est pas ouvert", 422, { field: "country" });
    await tx.user.update({ where: { id: userId }, data: { country: input.country } });
    await audit(tx, { actorId: actor.id, action: "user.country", entity: "user", entityId: userId, before: { country: user.country }, after: { country: input.country }, reason: input.reason, origin: actor });
  });
}

// --- Rôles ------------------------------------------------------------------

export async function listRoles(ctx: Context) {
  const roles = await ctx.db.role.findMany({ include: { permissions: true, _count: { select: { users: true } } }, orderBy: { code: "asc" } });
  return roles.map((role) => ({ code: role.code, nameFr: role.nameFr, nameEn: role.nameEn, description: role.description, system: role.system, users: role._count.users, permissions: role.permissions.map((item) => item.permissionCode) }));
}

/** Nul ne s'attribue un rôle, ni n'accorde une permission qu'il n'a pas. */
export async function setRoles(ctx: Context, userId: string, roles: string[], actor: Actor): Promise<void> {
  if (userId === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas modifier vos propres rôles", 403);
  const wanted = [...new Set(["USER", ...roles])];
  await ctx.db.$transaction(async (tx) => {
    const [known, current] = await Promise.all([tx.role.findMany({ where: { code: { in: wanted } }, include: { permissions: true } }), tx.userRole.findMany({ where: { userId } })]);
    if (known.length !== wanted.length) throw new DomainError("UNKNOWN_ROLE", "Rôle inconnu", 422, { field: "roles" });
    const granted = known.filter((role) => !current.some((item) => item.roleCode === role.code));
    if (granted.some((role) => role.permissions.some((item) => !actor.permissions.has(item.permissionCode)))) throw new DomainError("FORBIDDEN", "Vous ne pouvez pas accorder une permission que vous n'avez pas", 403);
    const removed = current.filter((item) => !wanted.includes(item.roleCode));
    if (removed.some((item) => item.roleCode === "ADMIN") && (await tx.userRole.count({ where: { roleCode: "ADMIN", user: { status: "ACTIVE" } } })) <= 1) {
      throw conflict("LAST_ADMIN", "Il doit rester au moins un administrateur");
    }
    await tx.userRole.deleteMany({ where: { userId, roleCode: { notIn: wanted } } });
    await tx.userRole.createMany({ data: granted.map((role) => ({ userId, roleCode: role.code, grantedBy: actor.id })) });
    await audit(tx, { actorId: actor.id, action: "user.roles", entity: "user", entityId: userId, before: current.map((item) => item.roleCode), after: wanted, origin: actor });
  });
  // Les droits retirés cessent aussitôt, y compris dans les onglets ouverts.
  await revokeSessions(ctx, userId, { reason: "ROLES_CHANGED" });
}

export async function saveRole(ctx: Context, input: z.output<typeof roleDefinitionSchema>, actor: Actor): Promise<void> {
  const unknown = input.permissions.filter((code) => !PERMISSION_CODES.includes(code as Permission));
  if (unknown.length) throw new DomainError("UNKNOWN_PERMISSION", `Permission inconnue : ${unknown.join(", ")}`, 422);
  if (input.code === "ADMIN" || input.code === "USER") throw new DomainError("ROLE_LOCKED", "Ce rôle ne se modifie pas", 403);
  if (input.permissions.some((code) => !actor.permissions.has(code))) throw new DomainError("FORBIDDEN", "Vous ne pouvez pas accorder une permission que vous n'avez pas", 403);
  await ctx.db.$transaction(async (tx) => {
    const before = await tx.rolePermission.findMany({ where: { roleCode: input.code } });
    const names = { nameFr: input.nameFr, nameEn: input.nameEn, description: input.description };
    await tx.role.upsert({ where: { code: input.code }, create: { code: input.code, ...names }, update: names });
    await tx.rolePermission.deleteMany({ where: { roleCode: input.code } });
    await tx.rolePermission.createMany({ data: input.permissions.map((permissionCode) => ({ roleCode: input.code, permissionCode })) });
    await audit(tx, { actorId: actor.id, action: "role.save", entity: "role", entityId: input.code, before: before.map((item) => item.permissionCode), after: input.permissions, origin: actor });
  });
}

export const sensitive = (permission: Permission): boolean => SENSITIVE_PERMISSIONS.includes(permission);

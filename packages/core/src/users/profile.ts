import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { AnyDatabase, User, VerificationType } from "@taskora/database";
import { levelFor, MANDATORY_GROUPS, NOTIFICATION_GROUPS, VERIFICATION_LEVELS, type FilePurpose } from "@taskora/shared";
import { consumeToken, issueToken, reauthenticate, revokeSessions } from "../auth/auth.js";
import { notify, queueEmail } from "../communication/notify.js";
import { balances } from "../ledger/ledger.js";
import { audit, securityEvent, type Actor, type Context, type Origin } from "../platform/context.js";
import { randomToken, sha256Hex } from "../platform/crypto.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";
import { inspectFile } from "../platform/storage.js";
import { enforceLimit } from "../platform/store.js";

/** Niveau atteint (CDC 4.4). L'identité vérifiée dispense du téléphone. */
export async function verificationLevel(db: AnyDatabase, user: User): Promise<number> {
  if (!user.emailVerifiedAt) return VERIFICATION_LEVELS.NONE;
  if (user.approvedAt) return VERIFICATION_LEVELS.APPROVED;
  const identity = await db.userVerification.findFirst({ where: { userId: user.id, type: "IDENTITY", status: "APPROVED", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { id: true } });
  if (identity) return VERIFICATION_LEVELS.IDENTITY;
  const profile = await db.userProfile.findUnique({ where: { userId: user.id }, select: { phoneVerifiedAt: true } });
  return profile?.phoneVerifiedAt ? VERIFICATION_LEVELS.PHONE : VERIFICATION_LEVELS.EMAIL;
}

export async function accountView(ctx: Context, user: User) {
  const [profile, level, verifications, unread, deletion] = await Promise.all([
    ctx.db.userProfile.findUnique({ where: { userId: user.id } }),
    verificationLevel(ctx.db, user),
    ctx.db.userVerification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, select: { id: true, type: true, status: true, reason: true, createdAt: true, completedAt: true } }),
    ctx.db.notification.count({ where: { userId: user.id, readAt: null } }),
    ctx.db.dataRequest.findFirst({ where: { userId: user.id, type: "DELETION", status: "PENDING" }, select: { scheduledAt: true } }),
  ]);
  return {
    id: user.id,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    phone: profile?.phone ?? null,
    phoneVerified: Boolean(profile?.phoneVerifiedAt),
    avatarFileId: profile?.avatarFileId ?? null,
    country: user.country,
    locale: user.locale,
    timezone: user.timezone,
    status: user.status,
    statusReason: user.statusReason,
    suspendedUntil: user.suspendedUntil,
    verificationLevel: level,
    verifications,
    hasPassword: Boolean(user.passwordHash),
    hasGoogle: Boolean(user.googleId),
    mfaEnabled: Boolean(user.mfaEnabledAt),
    recoveryCodesLeft: user.mfaRecoveryHashes.length,
    withdrawalsLockedUntil: user.withdrawalsLockedUntil,
    progression: (await ctx.settings.flag("levels")) ? levelFor(user.xp) : null,
    unreadNotifications: unread,
    deletionScheduledAt: deletion?.scheduledAt ?? null,
    smsAvailable: Boolean(ctx.config.SMS_WEBHOOK_URL),
    identityAvailable: Boolean(ctx.config.KYC_START_URL),
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export async function updateProfile(ctx: Context, user: User, input: { firstName?: string; lastName?: string; locale?: string; timezone?: string; phone?: string }): Promise<void> {
  const profile = await ctx.db.userProfile.findUniqueOrThrow({ where: { userId: user.id } });
  const verified = await ctx.db.userVerification.count({ where: { userId: user.id, type: "IDENTITY", status: "APPROVED" } });
  const renamed = (input.firstName !== undefined && input.firstName !== profile.firstName) || (input.lastName !== undefined && input.lastName !== profile.lastName);
  // Le nom a été comparé à une pièce d'identité : le changer passe par le support.
  if (verified && renamed) throw conflict("NAME_LOCKED", "Votre identité est vérifiée : écrivez au support pour corriger votre nom");
  if (input.timezone) {
    try {
      new Intl.DateTimeFormat("fr", { timeZone: input.timezone });
    } catch {
      throw new DomainError("INVALID_TIMEZONE", "Fuseau horaire inconnu", 422, { field: "timezone" });
    }
  }
  const phoneChanged = input.phone !== undefined && (input.phone || null) !== profile.phone;
  await ctx.db.$transaction([
    ctx.db.user.update({ where: { id: user.id }, data: { locale: input.locale, timezone: input.timezone } }),
    ctx.db.userProfile.update({
      where: { userId: user.id },
      data: { firstName: input.firstName, lastName: input.lastName, ...(phoneChanged ? { phone: input.phone || null, phoneVerifiedAt: null } : {}) },
    }),
  ]);
}

/**
 * Le pays détermine les missions et les moyens de paiement : en changer
 * librement permettrait de contourner les conditions des partenaires. La
 * demande est donc instruite par l'équipe.
 */
export async function requestCountryChange(ctx: Context, user: User, input: { country: string; reason: string }) {
  if (input.country === user.country) throw conflict("SAME_COUNTRY", "Il s'agit déjà de votre pays");
  const country = await ctx.db.country.findUnique({ where: { code: input.country } });
  if (!country?.signupAllowed) throw new DomainError("COUNTRY_REFUSED", "Ce pays n'est pas ouvert", 422, { field: "country" });
  const { createTicket } = await import("../communication/support.js");
  return createTicket(ctx, user.id, {
    category: "ACCOUNT",
    subject: `Changement de pays : ${user.country} vers ${input.country}`,
    message: input.reason,
    fileIds: [],
  });
}

// --- E-mail et téléphone ----------------------------------------------------

export async function requestEmailChange(ctx: Context, user: User, input: { email: string; password?: string; code?: string }, origin: Origin): Promise<void> {
  await reauthenticateWithPassword(ctx, user, input.password, input.code);
  await enforceLimit(ctx.store, "email-change", user.id, 5, 86_400);
  if (input.email === user.email) throw conflict("SAME_EMAIL", "Il s'agit déjà de votre adresse");
  if (await ctx.db.user.findUnique({ where: { email: input.email }, select: { id: true } })) throw conflict("EMAIL_TAKEN", "Cette adresse ne peut pas être utilisée");
  const token = await issueToken(ctx.db, ctx.now(), user.id, "EMAIL_CHANGE", 86_400_000, { email: input.email });
  await securityEvent(ctx.db, "EMAIL_CHANGE_REQUESTED", user.id, origin, undefined, "WARNING");
  await queueEmail(ctx, { userId: user.id, to: input.email, locale: user.locale, template: "CHANGE_EMAIL", params: {}, link: `/confirm-email?token=${token}` });
}

/** Le mot de passe s'il existe ; à défaut, la preuve que reauthenticate exige (code de double authentification ou code e-mail). */
async function reauthenticateWithPassword(ctx: Context, user: User, password: string | undefined, code?: string): Promise<void> {
  if (user.passwordHash) await reauthenticate(ctx, { ...user, mfaEnabledAt: null }, { password });
  else await reauthenticate(ctx, user, { code });
}

export async function confirmEmailChange(ctx: Context, value: string, origin: Origin): Promise<void> {
  const hours = await ctx.settings.get("withdrawals.passwordCooldownHours");
  const userId = await ctx.db.$transaction(async (tx) => {
    const token = await consumeToken(tx, ctx.now(), "EMAIL_CHANGE", value);
    const email = (token.payload as { email?: string } | null)?.email;
    if (!email) throw new DomainError("TOKEN_INVALID", "Ce lien n'est plus valable", 410);
    try {
      await tx.user.update({ where: { id: token.userId }, data: { email, emailVerifiedAt: ctx.now(), googleId: null, withdrawalsLockedUntil: new Date(ctx.now().getTime() + hours * 3_600_000) } });
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("EMAIL_TAKEN", "Cette adresse ne peut pas être utilisée");
      throw error;
    }
    await securityEvent(tx, "EMAIL_CHANGED", token.userId, origin, undefined, "WARNING");
    return token.userId;
  });
  await revokeSessions(ctx, userId, { reason: "EMAIL_CHANGED" });
}

export async function sendPhoneCode(ctx: Context, user: User): Promise<void> {
  if (!ctx.config.SMS_WEBHOOK_URL) throw new DomainError("SMS_DISABLED", "La vérification par SMS n'est pas disponible", 503);
  const profile = await ctx.db.userProfile.findUniqueOrThrow({ where: { userId: user.id } });
  if (!profile.phone) throw new DomainError("PHONE_MISSING", "Enregistrez d'abord votre numéro", 422, { field: "phone" });
  if (profile.phoneVerifiedAt) throw conflict("PHONE_VERIFIED", "Ce numéro est déjà vérifié");
  const other = await ctx.db.userProfile.count({ where: { phone: profile.phone, phoneVerifiedAt: { not: null }, userId: { not: user.id } } });
  if (other) throw conflict("PHONE_TAKEN", "Ce numéro est déjà rattaché à un autre compte");
  await enforceLimit(ctx.store, "sms", user.id, 4, 86_400);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  // Le numéro entre dans l'empreinte : un code ne valide pas un numéro changé entre-temps.
  await issueToken(ctx.db, ctx.now(), user.id, "PHONE_OTP", 10 * 60_000, { phone: profile.phone }, `${user.id}:${profile.phone}:${code}`);
  await ctx.http(ctx.config.SMS_WEBHOOK_URL, {
    method: "POST",
    headers: ctx.config.SMS_WEBHOOK_TOKEN ? { authorization: `Bearer ${ctx.config.SMS_WEBHOOK_TOKEN}` } : {},
    json: { to: profile.phone, message: user.locale === "en" ? `${code} is your Taskora code. Never share it.` : `${code} est votre code Taskora. Ne le communiquez à personne.` },
  });
}

export async function confirmPhone(ctx: Context, user: User, code: string, origin: Origin): Promise<void> {
  await enforceLimit(ctx.store, "phone-code", user.id, 8, 3600);
  const profile = await ctx.db.userProfile.findUniqueOrThrow({ where: { userId: user.id } });
  await ctx.db.$transaction(async (tx) => {
    try {
      await consumeToken(tx, ctx.now(), "PHONE_OTP", `${user.id}:${profile.phone}:${code}`);
    } catch {
      throw new DomainError("INVALID_CODE", "Code incorrect ou expiré", 401, { field: "code" });
    }
    await tx.userProfile.update({ where: { userId: user.id }, data: { phoneVerifiedAt: ctx.now() } });
    await tx.userVerification.create({ data: { userId: user.id, type: "PHONE", status: "APPROVED", provider: "sms", completedAt: ctx.now() } });
    await securityEvent(tx, "PHONE_VERIFIED", user.id, origin);
  });
}

// --- Identité ---------------------------------------------------------------

/**
 * La pièce d'identité est déposée chez le prestataire, jamais chez Taskora
 * (CDC 4.4). On ne reçoit que la référence du dossier et son issue.
 */
export async function startIdentityCheck(ctx: Context, user: User): Promise<{ url: string }> {
  if (!ctx.config.KYC_START_URL) throw new DomainError("KYC_DISABLED", "La vérification d'identité n'est pas encore ouverte", 503);
  const open = await ctx.db.userVerification.findFirst({ where: { userId: user.id, type: "IDENTITY", status: { in: ["PENDING", "APPROVED"] } }, orderBy: { createdAt: "desc" } });
  if (open?.status === "APPROVED") throw conflict("IDENTITY_VERIFIED", "Votre identité est déjà vérifiée");
  const providerRef = open?.providerRef ?? randomToken(18);
  if (!open) await ctx.db.userVerification.create({ data: { userId: user.id, type: "IDENTITY", provider: ctx.config.KYC_PROVIDER ?? "kyc", providerRef } });
  return { url: ctx.config.KYC_START_URL.replace("{reference}", encodeURIComponent(providerRef)).replace("{locale}", user.locale) };
}

/**
 * Réponse du prestataire de vérification d'identité (CDC 4.4). Taskora ne reçoit
 * qu'une décision, jamais les pièces : l'équipe ne voit donc aucun document.
 * Format attendu : JSON `{ reference, status: approved|rejected|pending, reason?, expiresAt? }`,
 * signé par HMAC-SHA256 du corps brut dans l'en-tête `x-signature`.
 */
export async function receiveIdentityWebhook(ctx: Context, input: { rawBody: string; signature: string | undefined; ip?: string }): Promise<"accepted" | "duplicate" | "invalid"> {
  const secret = ctx.config.KYC_WEBHOOK_SECRET;
  if (!secret) throw notFound("Prestataire");
  const expected = createHmac("sha256", secret).update(input.rawBody).digest();
  const given = Buffer.from((input.signature ?? "").replace(/^sha256=/, ""), "hex");
  const valid = given.length === expected.length && timingSafeEqual(given, expected);
  const dedupeKey = `kyc:${sha256Hex(input.rawBody)}`;
  try {
    await ctx.db.webhookEvent.create({ data: { source: "KYC", method: "POST", url: "/kyc", headers: {}, body: valid ? null : input.rawBody.slice(0, 2_000), ip: input.ip, signatureValid: valid, dedupeKey, status: valid ? "PROCESSING" : "REJECTED" } });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { duplicates: { increment: 1 } } });
    return valid ? "duplicate" : "invalid";
  }
  if (!valid) return "invalid";
  let body: { reference?: unknown; status?: unknown; reason?: unknown; expiresAt?: unknown };
  try {
    body = JSON.parse(input.rawBody) as typeof body;
  } catch {
    await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { status: "FAILED", lastError: "JSON illisible" } });
    return "invalid";
  }
  const status = ({ approved: "APPROVED", rejected: "REJECTED", pending: "PENDING" } as const)[String(body.status).toLowerCase() as "approved"];
  const verification = typeof body.reference === "string" ? await ctx.db.userVerification.findFirst({ where: { type: "IDENTITY", providerRef: body.reference } }) : null;
  if (!status || !verification) {
    await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { status: "IGNORED", lastError: verification ? "Statut inconnu" : "Référence inconnue", processedAt: ctx.now() } });
    return "accepted";
  }
  const expiresAt = typeof body.expiresAt === "string" && !Number.isNaN(Date.parse(body.expiresAt)) ? new Date(body.expiresAt) : undefined;
  await decideVerification(ctx, verification.userId, { type: "IDENTITY", status, reason: typeof body.reason === "string" ? body.reason.slice(0, 500) : "Décision du prestataire", providerRef: verification.providerRef ?? undefined, expiresAt }, null);
  await ctx.db.webhookEvent.update({ where: { dedupeKey }, data: { status: "PROCESSED", processedAt: ctx.now() } });
  return "accepted";
}

export async function decideVerification(
  ctx: Context,
  userId: string,
  input: { type: "PHONE" | "IDENTITY" | "ACCOUNT"; status: "APPROVED" | "REJECTED" | "PENDING"; reason: string; provider?: string; providerRef?: string; expiresAt?: Date },
  actor: Actor | null,
): Promise<void> {
  const user = await ctx.db.user.findUnique({ where: { id: userId } });
  if (!user) throw notFound("Utilisateur");
  if (actor?.id === userId) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas vérifier votre propre compte", 403);
  const now = ctx.now();
  await ctx.db.$transaction(async (tx) => {
    const type: VerificationType = input.type;
    const pending = await tx.userVerification.findFirst({ where: { userId, type, status: "PENDING", ...(input.providerRef ? { providerRef: input.providerRef } : {}) }, orderBy: { createdAt: "desc" } });
    const data = { status: input.status, reason: input.reason, reviewedBy: actor?.id, completedAt: input.status === "PENDING" ? null : now, expiresAt: input.expiresAt };
    if (pending) await tx.userVerification.update({ where: { id: pending.id }, data });
    else await tx.userVerification.create({ data: { userId, type, provider: input.provider ?? (actor ? "manual" : undefined), providerRef: input.providerRef, ...data } });
    if (type === "ACCOUNT") await tx.user.update({ where: { id: userId }, data: { approvedAt: input.status === "APPROVED" ? now : null } });
    if (type === "PHONE") await tx.userProfile.update({ where: { userId }, data: { phoneVerifiedAt: input.status === "APPROVED" ? now : null } });
    await audit(tx, { actorId: actor?.id, action: "user.verify", entity: "user", entityId: userId, after: { type, status: input.status }, reason: input.reason, origin: actor ?? undefined });
  });
  if (input.status === "PENDING") await notify(ctx, { userId, type: "VERIFICATION_REQUIRED", params: {}, link: "/app/settings/verification" });
  else await notify(ctx, { userId, type: "VERIFICATION_DECIDED", params: { status: input.status, reason: input.reason }, link: "/app/settings/verification" });
}

// --- Notifications ----------------------------------------------------------

export async function readPreferences(ctx: Context, userId: string) {
  const rows = await ctx.db.notificationPreference.findMany({ where: { userId } });
  return NOTIFICATION_GROUPS.map((group) => {
    const row = rows.find((item) => item.group === group);
    return { group, mandatory: MANDATORY_GROUPS.includes(group), inApp: row?.inApp ?? true, email: row?.email ?? true, push: row?.push ?? false };
  });
}

export async function savePreferences(ctx: Context, userId: string, preferences: Array<{ group: string; inApp: boolean; email: boolean; push: boolean }>): Promise<void> {
  await ctx.db.$transaction(
    preferences.map(({ group, ...values }) => ctx.db.notificationPreference.upsert({ where: { userId_group: { userId, group } }, create: { userId, group, ...values }, update: values })),
  );
}

// --- Fichiers ---------------------------------------------------------------

export async function storeFile(ctx: Context, ownerId: string, purpose: FilePurpose, file: { name: string; data: Buffer }) {
  await enforceLimit(ctx.store, "upload", ownerId, 60, 3600);
  const mime = inspectFile(purpose, file.data);
  const extension = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" }[mime]!;
  const key = `${purpose}/${ctx.now().toISOString().slice(0, 7)}/${randomToken(18)}.${extension}`;
  await ctx.storage.put(key, file.data, mime);
  const stored = await ctx.db.storedFile.create({
    data: { ownerId, purpose, key, name: file.name.replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 120) || `fichier.${extension}`, mime, size: file.data.length, sha256: sha256Hex(file.data) },
  });
  if (purpose === "avatar") await ctx.db.userProfile.update({ where: { userId: ownerId }, data: { avatarFileId: stored.id } });
  return { id: stored.id, name: stored.name, mime, size: stored.size };
}

/** Titulaire du fichier, ou membre de l'équipe dont la permission couvre son usage. */
export async function readFile(ctx: Context, fileId: string, viewer: { id: string; permissions: ReadonlySet<string> }) {
  const file = await ctx.db.storedFile.findUnique({ where: { id: fileId } });
  if (!file) throw notFound("Fichier");
  const needed: Record<string, string> = { proof: "submissions.review", support: "support.read", payment: "withdrawals.read", avatar: "users.read" };
  let allowed = file.ownerId === viewer.id || viewer.permissions.has(needed[file.purpose] ?? "users.manage");
  if (!allowed && file.purpose === "support") {
    // Une pièce jointe par l'équipe à une réponse est lisible par le demandeur.
    allowed = (await ctx.db.supportMessage.count({ where: { fileIds: { has: fileId }, internal: false, ticket: { userId: viewer.id } } })) > 0;
  }
  if (!allowed) throw notFound("Fichier");
  return { file, data: await ctx.storage.get(file.key) };
}

// --- Vie privée -------------------------------------------------------------

export async function listDataRequests(ctx: Context, userId: string) {
  return ctx.db.dataRequest.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, type: true, status: true, scheduledAt: true, completedAt: true, fileId: true, createdAt: true } });
}

export async function requestExport(ctx: Context, userId: string): Promise<void> {
  await enforceLimit(ctx.store, "export", userId, 2, 86_400);
  const pending = await ctx.db.dataRequest.count({ where: { userId, type: "EXPORT", status: "PENDING" } });
  if (!pending) await ctx.db.dataRequest.create({ data: { userId, type: "EXPORT" } });
}

export async function requestDeletion(ctx: Context, user: User, input: { password?: string; code?: string }, origin: Origin): Promise<{ scheduledAt: Date }> {
  await reauthenticate(ctx, user, input);
  const open = await ctx.db.withdrawal.count({ where: { userId: user.id, status: { in: ["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING"] } } });
  if (open) throw conflict("WITHDRAWAL_PENDING", "Attendez la fin de votre retrait en cours");
  const days = await ctx.settings.get("privacy.deletionGraceDays");
  const scheduledAt = new Date(ctx.now().getTime() + days * 86_400_000);
  await ctx.db.$transaction(async (tx) => {
    await tx.dataRequest.updateMany({ where: { userId: user.id, type: "DELETION", status: "PENDING" }, data: { status: "CANCELLED" } });
    await tx.dataRequest.create({ data: { userId: user.id, type: "DELETION", scheduledAt } });
    await securityEvent(tx, "DELETION_REQUESTED", user.id, origin, undefined, "WARNING");
  });
  await revokeSessions(ctx, user.id, { reason: "DELETION_REQUESTED" });
  await queueEmail(ctx, { userId: user.id, to: user.email, locale: user.locale, template: "DELETION_SCHEDULED", params: { date: new Intl.DateTimeFormat(user.locale, { dateStyle: "long", timeZone: "UTC" }).format(scheduledAt) }, link: "/login" });
  return { scheduledAt };
}

/** Exécute les demandes d'accès et de suppression arrivées à échéance. */
export async function processDataRequests(ctx: Context): Promise<{ exported: number; erased: number; expired: number }> {
  const now = ctx.now();
  const result = { exported: 0, erased: 0, expired: 0 };
  for (const request of await ctx.db.dataRequest.findMany({ where: { type: "EXPORT", status: "PENDING" }, take: 50 })) {
    const content = Buffer.from(JSON.stringify(await collectPersonalData(ctx, request.userId), (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value), 2));
    const key = `export/${randomToken(18)}.json`;
    await ctx.storage.put(key, content, "application/json");
    const file = await ctx.db.storedFile.create({ data: { ownerId: request.userId, purpose: "export", key, name: "taskora-mes-donnees.json", mime: "application/json", size: content.length, sha256: sha256Hex(content) } });
    await ctx.db.dataRequest.update({ where: { id: request.id }, data: { status: "COMPLETED", completedAt: now, fileId: file.id } });
    await notify(ctx, { userId: request.userId, type: "DATA_EXPORT_READY", params: {}, link: "/app/settings/privacy", dedupeKey: `export:${request.id}` });
    result.exported += 1;
  }
  // L'export rassemble toute une vie numérique : il ne reste en ligne que sept jours.
  for (const file of await ctx.db.storedFile.findMany({ where: { purpose: "export", createdAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } }, take: 100 })) {
    await ctx.storage.delete(file.key);
    await ctx.db.storedFile.delete({ where: { id: file.id } });
    result.expired += 1;
  }
  for (const request of await ctx.db.dataRequest.findMany({ where: { type: "DELETION", status: "PENDING", scheduledAt: { lte: now } }, take: 50 })) {
    await eraseUser(ctx, request.userId);
    await ctx.db.dataRequest.update({ where: { id: request.id }, data: { status: "COMPLETED", completedAt: now } });
    result.erased += 1;
  }
  return result;
}

async function collectPersonalData(ctx: Context, userId: string) {
  const user = await ctx.db.user.findUniqueOrThrow({
    where: { id: userId },
    omit: { passwordHash: true, mfaSecretEnc: true, mfaRecoveryHashes: true, riskLevel: true, riskScore: true },
    include: {
      profile: true,
      consents: true,
      verifications: { omit: { reviewedBy: true } },
      notificationPrefs: true,
      sessions: { select: { ip: true, country: true, userAgent: true, createdAt: true, lastSeenAt: true, revokedAt: true } },
      withdrawalMethods: { select: { channelCode: true, holderName: true, destinationMask: true, createdAt: true, archivedAt: true } },
      withdrawals: { omit: { destinationEnc: true, riskLevel: true, reviewReasons: true, approvedBy: true } },
      conversions: { omit: { flags: true, grossMicros: true } },
      submissions: { omit: { reviewedBy: true } },
      disputes: { omit: { handledBy: true } },
      tickets: { include: { messages: { where: { internal: false } } } },
    },
  });
  const movements = await ctx.db.ledgerEntry.findMany({ where: { account: { userId } }, select: { direction: true, amountMicros: true, createdAt: true, account: { select: { kind: true } }, transaction: { select: { reference: true, type: true, description: true } } }, orderBy: { createdAt: "asc" } });
  return { generatedAt: ctx.now().toISOString(), unit: "Montants en micro-dollars (1 USD = 1000000)", user, movements };
}

/**
 * Anonymise le compte. Les écritures comptables restent, rattachées à un
 * compte sans identité : la loi impose de conserver la trace des paiements,
 * et le registre est de toute façon en ajout seul (CDC 21).
 */
export async function eraseUser(ctx: Context, userId: string): Promise<void> {
  const files = await ctx.db.storedFile.findMany({ where: { ownerId: userId } });
  for (const file of files) await ctx.storage.delete(file.key).catch((error: unknown) => ctx.logger.warn({ err: error }, "Fichier déjà absent"));
  const remaining = await balances(ctx.db, userId);
  await ctx.db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { email: `supprime-${userId}@invalid`, passwordHash: null, googleId: null, status: "DELETED", deletedAt: ctx.now(), birthDate: null, mfaSecretEnc: null, mfaEnabledAt: null, mfaRecoveryHashes: [], statusReason: null },
    });
    await tx.userProfile.update({ where: { userId }, data: { firstName: "Compte", lastName: "supprimé", phone: null, phoneVerifiedAt: null, avatarFileId: null } });
    await tx.storedFile.deleteMany({ where: { ownerId: userId } });
    const owned = { where: { userId } };
    await tx.userSession.deleteMany(owned);
    await tx.userDevice.deleteMany(owned);
    await tx.authToken.deleteMany(owned);
    await tx.notification.deleteMany(owned);
    await tx.notificationPreference.deleteMany(owned);
    await tx.pushSubscription.deleteMany(owned);
    await tx.securityEvent.deleteMany(owned);
    await tx.partnerUser.deleteMany(owned);
    await tx.testimonial.deleteMany(owned);
    await tx.emailLog.updateMany({ where: { userId }, data: { recipient: "supprimé", userId: null } });
    await tx.withdrawalMethod.updateMany({ where: { userId }, data: { holderName: "supprimé", destinationEnc: "", destinationMask: "supprimé", destinationHash: `supprime-${userId}`, label: null, archivedAt: ctx.now(), isPrimary: false } });
    await tx.withdrawal.updateMany({ where: { userId }, data: { holderName: "supprimé", destinationEnc: "", destinationMask: "supprimé" } });
    await tx.offerClick.updateMany({ where: { userId }, data: { ipHash: null, deviceHash: null, userAgent: null } });
    await tx.manualSubmission.updateMany({ where: { userId }, data: { answers: {}, fileIds: [] } });
    await tx.supportMessage.updateMany({ where: { authorId: userId, fromStaff: false }, data: { body: "[message supprimé]", fileIds: [] } });
    await tx.supportTicket.updateMany({ where: { userId }, data: { subject: "[demande supprimée]" } });
    await audit(tx, { action: "user.erase", entity: "user", entityId: userId, after: { availableMicros: remaining.available, pendingMicros: remaining.pending } });
  });
}

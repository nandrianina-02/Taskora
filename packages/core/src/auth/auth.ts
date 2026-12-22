import type { AuthTokenType, DatabaseTx, Prisma, User } from "@taskora/database";
import { CONSENT_DOCUMENTS, isKnownCountry, type Locale } from "@taskora/shared";
import type { loginSchema, registerSchema, z } from "@taskora/validation";
import { notify, queueEmail } from "../communication/notify.js";
import { isBlocked, isDisposable } from "../fraud/risk.js";
import { ensureReferralCode, linkReferral } from "../growth/referrals.js";
import { openWallet } from "../ledger/ledger.js";
import { audit, securityEvent, type Context, type Origin } from "../platform/context.js";
import { randomInt } from "node:crypto";
import { burnPasswordTime, generateTotpSecret, hashPassword, randomCode, randomToken, sha256Hex, totpUri, verifyPassword, verifyTotp } from "../platform/crypto.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";
import { enforceLimit } from "../platform/store.js";

const DAY = 86_400_000;
const SESSION_DAYS = 30;
const STAFF_SESSION_HOURS = 12;

export interface SessionResult {
  token: string;
  expiresAt: Date;
  userId: string;
}
export type LoginResult = { kind: "session"; session: SessionResult } | { kind: "mfa"; challenge: string };

// --- Protection contre les robots -------------------------------------------

export async function verifyCaptcha(ctx: Context, token: string | undefined, ip: string | undefined): Promise<void> {
  const secret = ctx.config.TURNSTILE_SECRET_KEY;
  if (!secret) return;
  if (!token) throw new DomainError("CAPTCHA_REQUIRED", "Vérification anti-robot requise", 422);
  const { data } = await ctx.http<{ success?: boolean }>("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    form: { secret, response: token, ...(ip ? { remoteip: ip } : {}) },
    timeoutMs: 8_000,
  });
  if (!data.success) throw new DomainError("CAPTCHA_FAILED", "La vérification anti-robot a échoué", 422);
}

// --- Jetons à usage unique --------------------------------------------------

async function issueToken(tx: DatabaseTx | Context["db"], now: Date, userId: string, type: AuthTokenType, ttlMs: number, payload?: Prisma.InputJsonValue, value = randomToken()): Promise<string> {
  // Un nouveau lien annule les précédents du même type.
  await tx.authToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: now } });
  await tx.authToken.create({ data: { userId, type, tokenHash: sha256Hex(`${type}:${value}`), payload, expiresAt: new Date(now.getTime() + ttlMs) } });
  return value;
}

async function consumeToken(tx: DatabaseTx, now: Date, type: AuthTokenType, value: string) {
  const tokenHash = sha256Hex(`${type}:${value}`);
  // Consommation atomique : un lien ouvert deux fois ne sert qu'une fois.
  const used = await tx.authToken.updateMany({ where: { tokenHash, type, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (used.count === 0) throw new DomainError("TOKEN_INVALID", "Ce lien n'est plus valable", 410);
  return tx.authToken.findUniqueOrThrow({ where: { tokenHash } });
}

// --- Inscription ------------------------------------------------------------

export function ageAt(birthDate: Date, now: Date): number {
  const age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  const before = now.getUTCMonth() < birthDate.getUTCMonth() || (now.getUTCMonth() === birthDate.getUTCMonth() && now.getUTCDate() < birthDate.getUTCDate());
  return before ? age - 1 : age;
}

interface NewAccount {
  email: string;
  passwordHash: string | null;
  googleId?: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  country: string;
  locale: Locale;
  timezone?: string;
  birthDate: string;
  referralCode?: string;
}

async function assertSignupAllowed(ctx: Context, input: { email: string; country: string; birthDate: string }, origin: Origin): Promise<void> {
  if (!(await ctx.settings.get("platform.signupOpen"))) throw new DomainError("SIGNUP_CLOSED", "Les inscriptions sont momentanément fermées", 403);
  const country = isKnownCountry(input.country) ? await ctx.db.country.findUnique({ where: { code: input.country } }) : null;
  if (!country?.signupAllowed) throw new DomainError("COUNTRY_REFUSED", "Les inscriptions ne sont pas ouvertes dans ce pays", 403, { field: "country" });
  const birth = new Date(`${input.birthDate}T00:00:00Z`);
  if (ageAt(birth, ctx.now()) < country.minAge) throw new DomainError("TOO_YOUNG", `Il faut avoir au moins ${country.minAge} ans`, 403, { field: "birthDate", minAge: country.minAge });
  if (birth.getUTCFullYear() < 1905) throw new DomainError("INVALID_BIRTHDATE", "Date de naissance invalide", 422, { field: "birthDate" });
  if (isDisposable(input.email)) throw new DomainError("EMAIL_REFUSED", "Utilisez une adresse e-mail permanente", 422, { field: "email" });
  const blocked = await isBlocked(ctx, [
    { type: "EMAIL", value: input.email },
    { type: "EMAIL_DOMAIN", value: input.email.split("@")[1] },
    { type: "IP", value: origin.ip },
    { type: "COUNTRY", value: input.country },
    { type: "DEVICE", value: origin.deviceId ? ctx.cipher.fingerprint("device", origin.deviceId) : undefined },
  ]);
  if (blocked) throw new DomainError("SIGNUP_REFUSED", "L'inscription n'est pas possible. Contactez le support si vous pensez à une erreur.", 403);
}

async function createAccount(ctx: Context, tx: DatabaseTx, input: NewAccount, origin: Origin): Promise<User> {
  const now = ctx.now();
  const user = await tx.user.create({
    data: {
      email: input.email,
      passwordHash: input.passwordHash,
      googleId: input.googleId,
      emailVerifiedAt: input.emailVerified ? now : null,
      status: input.emailVerified ? "ACTIVE" : "PENDING",
      country: input.country,
      locale: input.locale,
      timezone: input.timezone || "UTC",
      birthDate: new Date(`${input.birthDate}T00:00:00Z`),
      profile: { create: { firstName: input.firstName, lastName: input.lastName } },
      roles: { create: { roleCode: "USER" } },
      verifications: { create: { type: "EMAIL", status: input.emailVerified ? "APPROVED" : "PENDING", completedAt: input.emailVerified ? now : null } },
    },
  });
  await openWallet(tx, user.id);
  await ensureReferralCode(tx, user.id);
  const ipHash = origin.ip ? ctx.cipher.fingerprint("ip", origin.ip) : undefined;
  for (const document of CONSENT_DOCUMENTS) {
    const page = await tx.contentPage.findFirst({ where: { slug: document, current: true }, orderBy: { version: "desc" }, select: { version: true } });
    await tx.userConsent.create({ data: { userId: user.id, document, version: page?.version ?? 1, ipHash } });
  }
  await linkReferral(ctx, tx, { refereeId: user.id, code: input.referralCode, country: input.country, deviceHash: origin.deviceId ? ctx.cipher.fingerprint("device", origin.deviceId) : undefined, ipHash });
  await securityEvent(tx, "ACCOUNT_CREATED", user.id, origin);
  return user;
}

/**
 * La réponse est la même que l'adresse soit libre ou déjà inscrite : sinon, le
 * formulaire révélerait qui possède un compte. Le titulaire, lui, est prévenu
 * par e-mail.
 */
export async function register(ctx: Context, input: z.output<typeof registerSchema>, origin: Origin): Promise<void> {
  if (input.website) return;
  await enforceLimit(ctx.store, "register-ip", origin.ip ?? "?", 8, 3600);
  await verifyCaptcha(ctx, input.captchaToken, origin.ip);
  await assertSignupAllowed(ctx, input, origin);
  const passwordHash = await hashPassword(input.password);

  const existing = await ctx.db.user.findUnique({ where: { email: input.email } });
  if (existing) {
    await enforceLimit(ctx.store, "account-exists", input.email, 3, 86_400).then(
      () => queueEmail(ctx, { userId: existing.id, to: existing.email, locale: existing.locale, template: "ACCOUNT_EXISTS", params: {} }),
      () => undefined,
    );
    return;
  }
  try {
    const { user, token } = await ctx.db.$transaction(async (tx) => {
      const created = await createAccount(ctx, tx, { ...input, passwordHash, emailVerified: false }, origin);
      return { user: created, token: await issueToken(tx, ctx.now(), created.id, "EMAIL_VERIFY", DAY) };
    });
    await queueEmail(ctx, { userId: user.id, to: user.email, locale: user.locale, template: "VERIFY_EMAIL", params: { name: input.firstName }, link: `/verify-email?token=${token}` });
  } catch (error) {
    if (!isUniqueViolation(error, "email")) throw error;
  }
}

/**
 * Compte de l'équipe, créé en ligne de commande (premier administrateur) ou par
 * un administrateur. Il passe par la même création que les membres : portefeuille,
 * consentements et code de parrainage existent aussi pour lui.
 */
export async function createStaffAccount(
  ctx: Context,
  input: { email: string; firstName: string; lastName: string; country: string; password: string; role: string; birthDate?: string },
): Promise<{ id: string; created: boolean }> {
  if (!(await ctx.db.role.count({ where: { code: input.role } }))) throw notFound("Rôle");
  const existing = await ctx.db.user.findUnique({ where: { email: input.email } });
  const passwordHash = await hashPassword(input.password);
  const origin: Origin = { userAgent: "ligne de commande" };
  const user = existing
    ? existing
    : await ctx.db.$transaction((tx) =>
        createAccount(ctx, tx, { email: input.email, passwordHash, emailVerified: true, firstName: input.firstName, lastName: input.lastName, country: input.country, locale: "fr", birthDate: input.birthDate ?? "1990-01-01" }, origin),
      );
  await ctx.db.$transaction(async (tx) => {
    if (existing) await tx.user.update({ where: { id: user.id }, data: { passwordHash, status: "ACTIVE", emailVerifiedAt: existing.emailVerifiedAt ?? ctx.now() } });
    await tx.userRole.upsert({ where: { userId_roleCode: { userId: user.id, roleCode: input.role } }, create: { userId: user.id, roleCode: input.role }, update: {} });
    await audit(tx, { action: "staff.create", entity: "user", entityId: user.id, after: { role: input.role, existing: Boolean(existing) }, origin });
  });
  return { id: user.id, created: !existing };
}

export async function resendVerification(ctx: Context, email: string, origin: Origin): Promise<void> {
  await enforceLimit(ctx.store, "verify-resend", `${origin.ip}:${email}`, 4, 3600);
  const user = await ctx.db.user.findUnique({ where: { email }, include: { profile: true } });
  if (!user || user.emailVerifiedAt || user.status === "DELETED") return;
  const token = await issueToken(ctx.db, ctx.now(), user.id, "EMAIL_VERIFY", DAY);
  await queueEmail(ctx, { userId: user.id, to: user.email, locale: user.locale, template: "VERIFY_EMAIL", params: { name: user.profile?.firstName ?? "" }, link: `/verify-email?token=${token}` });
}

export async function verifyEmail(ctx: Context, value: string, origin: Origin): Promise<SessionResult> {
  const now = ctx.now();
  const user = await ctx.db.$transaction(async (tx) => {
    const token = await consumeToken(tx, now, "EMAIL_VERIFY", value);
    const owner = await tx.user.findUniqueOrThrow({ where: { id: token.userId } });
    if (owner.status === "DELETED" || owner.status === "BANNED") throw new DomainError("TOKEN_INVALID", "Ce lien n'est plus valable", 410);
    const updated = await tx.user.update({ where: { id: owner.id }, data: { emailVerifiedAt: now, status: owner.status === "PENDING" ? "ACTIVE" : owner.status } });
    await tx.userVerification.updateMany({ where: { userId: owner.id, type: "EMAIL", status: "PENDING" }, data: { status: "APPROVED", completedAt: now } });
    await securityEvent(tx, "EMAIL_VERIFIED", owner.id, origin);
    const referral = await tx.referral.findFirst({ where: { refereeId: owner.id, status: "REGISTERED" } });
    if (referral) {
      await tx.notification.createMany({ data: [{ userId: referral.referrerId, type: "REFERRAL_JOINED", params: {}, link: "/app/referral", dedupeKey: `referral-joined:${referral.id}` }], skipDuplicates: true });
    }
    return updated;
  });
  const profile = await ctx.db.userProfile.findUnique({ where: { userId: user.id } });
  await notify(ctx, { userId: user.id, type: "WELCOME", params: { name: profile?.firstName ?? "" }, link: "/app/missions", dedupeKey: `welcome:${user.id}` });
  // Le lien prouve la possession de l'adresse : inutile de redemander le mot de passe,
  // sauf si une double authentification protège déjà le compte.
  if (user.mfaEnabledAt) throw new DomainError("LOGIN_REQUIRED", "Adresse confirmée, connectez-vous", 200);
  return openSession(ctx, user, origin);
}

// --- Sessions ---------------------------------------------------------------

function deviceLabel(userAgent: string | undefined): string {
  const agent = userAgent ?? "";
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Navigateur";
  const systemName = /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  return systemName ? `${browser}, ${systemName}` : browser;
}

export async function openSession(ctx: Context, user: User, origin: Origin, options: { mfa?: boolean } = {}): Promise<SessionResult> {
  const now = ctx.now();
  const token = randomToken();
  const staff = await ctx.db.userRole.count({ where: { userId: user.id, roleCode: { not: "USER" } } });
  const expiresAt = new Date(now.getTime() + (staff ? STAFF_SESSION_HOURS * 3_600_000 : SESSION_DAYS * DAY));
  const deviceHash = origin.deviceId ? ctx.cipher.fingerprint("device", origin.deviceId) : null;
  const ipHash = origin.ip ? ctx.cipher.fingerprint("ip", origin.ip) : null;
  const label = deviceLabel(origin.userAgent);

  let deletionCancelled = false;
  const isNewDevice = await ctx.db.$transaction(async (tx) => {
    let deviceId: string | null = null;
    let fresh = false;
    if (deviceHash) {
      const known = await tx.userDevice.findUnique({ where: { userId_deviceHash: { userId: user.id, deviceHash } } });
      if (known?.blockedAt) throw new DomainError("DEVICE_BLOCKED", "Cet appareil a été déconnecté par le titulaire du compte", 403);
      const others = await tx.userDevice.count({ where: { userId: user.id } });
      fresh = !known && others > 0;
      const seen = { label, lastIpHash: ipHash, lastCountry: origin.country, lastSeenAt: now };
      deviceId = (await tx.userDevice.upsert({ where: { userId_deviceHash: { userId: user.id, deviceHash } }, create: { userId: user.id, deviceHash, ...seen }, update: seen })).id;
    }
    await tx.userSession.create({
      data: { userId: user.id, tokenHash: sha256Hex(token), deviceId, ip: origin.ip, country: origin.country, userAgent: origin.userAgent?.slice(0, 400), mfaVerifiedAt: options.mfa ? now : null, expiresAt },
    });
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
    // Se reconnecter vaut renoncement à une suppression programmée ; le membre
    // en est prévenu, car la demande avait coupé toutes ses sessions.
    const cancelled = await tx.dataRequest.updateMany({ where: { userId: user.id, type: "DELETION", status: "PENDING" }, data: { status: "CANCELLED", completedAt: now } });
    deletionCancelled = cancelled.count > 0;
    await securityEvent(tx, "LOGIN_SUCCESS", user.id, origin, { device: label, newDevice: fresh });
    return fresh;
  });
  if (deletionCancelled) {
    await notify(ctx, { userId: user.id, type: "DELETION_CANCELLED", params: {}, link: "/app/settings/security", dedupeKey: `deletion-cancelled:${user.id}:${now.getTime()}` });
  }
  if (isNewDevice) {
    await notify(ctx, { userId: user.id, type: "SECURITY_NEW_LOGIN", params: { device: label, country: origin.country ?? "" }, link: "/app/settings/security", dedupeKey: `new-device:${user.id}:${deviceHash}` });
  }
  await ctx.queue.add("fraud", "fraud.assess", { userId: user.id, trigger: "login" }, { jobId: `assess:${user.id}:${Math.floor(now.getTime() / 600_000)}` });
  return { token, expiresAt, userId: user.id };
}

export interface ActiveSession {
  id: string;
  user: User;
  mfa: boolean;
  roles: string[];
  permissions: Set<string>;
}

export async function readSession(ctx: Context, token: string | undefined): Promise<ActiveSession | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const now = ctx.now();
  const session = await ctx.db.userSession.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: { user: { include: { roles: { include: { role: { include: { permissions: true } } } } } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= now) return null;
  const { roles, ...user } = session.user;
  if (user.status === "DELETED" || user.status === "BANNED") return null;
  if (user.status === "SUSPENDED" && user.suspendedUntil && user.suspendedUntil <= now) {
    // Fin de suspension : le portefeuille gelé par cette même décision se
    // dégèle avec elle. Un gel posé pour une autre raison (registre, fraude)
    // reste en place.
    await ctx.db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { status: "ACTIVE", statusReason: null, suspendedUntil: null } });
      await tx.wallet.updateMany({ where: { userId: user.id, status: "FROZEN", frozenReason: user.statusReason }, data: { status: "ACTIVE", frozenReason: null } });
      await audit(tx, { actorId: null, action: "user.status", entity: "user", entityId: user.id, before: { status: "SUSPENDED" }, after: { status: "ACTIVE" }, reason: "Fin de la suspension" });
    });
    user.status = "ACTIVE";
  }
  if (now.getTime() - session.lastSeenAt.getTime() > 5 * 60_000) {
    await ctx.db.userSession.update({ where: { id: session.id }, data: { lastSeenAt: now } });
  }
  return {
    id: session.id,
    user,
    mfa: Boolean(session.mfaVerifiedAt),
    roles: roles.map((item) => item.roleCode),
    permissions: new Set(roles.flatMap((item) => item.role.permissions.map((permission) => permission.permissionCode))),
  };
}

export async function revokeSessions(ctx: Context, userId: string, options: { except?: string; only?: string; reason: string }): Promise<number> {
  const { count } = await ctx.db.userSession.updateMany({
    where: { userId, revokedAt: null, ...(options.only ? { id: options.only } : {}), ...(options.except ? { NOT: { id: options.except } } : {}) },
    data: { revokedAt: ctx.now(), revokedReason: options.reason },
  });
  return count;
}

// --- Connexion --------------------------------------------------------------

const refused = () => new DomainError("INVALID_CREDENTIALS", "Adresse e-mail ou mot de passe incorrect", 401);

export async function login(ctx: Context, input: z.output<typeof loginSchema>, origin: Origin): Promise<LoginResult> {
  await enforceLimit(ctx.store, "login-ip", origin.ip ?? "?", 30, 900);
  // Après cinq échecs sur une adresse, on exige la vérification anti-robot ; après
  // quinze, on impose une pause. Bloquer plus tôt permettrait de verrouiller autrui.
  const failures = (await ctx.store.get<number>(`login-fail:${input.email}`)) ?? 0;
  if (failures >= 15) throw new DomainError("LOGIN_LOCKED", "Trop d'échecs. Réessayez dans quinze minutes ou réinitialisez votre mot de passe.", 429, { retryAfter: 900 });
  if (failures >= 5) await verifyCaptcha(ctx, input.captchaToken, origin.ip);

  const user = await ctx.db.user.findUnique({ where: { email: input.email } });
  let valid = false;
  if (user?.passwordHash && user.status !== "DELETED") {
    const check = await verifyPassword(input.password, user.passwordHash);
    valid = check.valid;
    if (check.valid && check.outdated) await ctx.db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.password) } });
  } else {
    await burnPasswordTime(input.password);
  }
  if (!valid || !user) {
    await ctx.store.set(`login-fail:${input.email}`, failures + 1, 900);
    if (user) await securityEvent(ctx.db, "LOGIN_FAILED", user.id, origin, undefined, failures >= 4 ? "WARNING" : "INFO");
    throw refused();
  }
  await ctx.store.delete(`login-fail:${input.email}`);
  assertCanSignIn(user);
  return finishLogin(ctx, user, origin);
}

function assertCanSignIn(user: User): void {
  if (user.status === "BANNED") throw new DomainError("ACCOUNT_BANNED", "Ce compte est fermé. Vous pouvez contester cette décision depuis la page Contact.", 403, { reason: user.statusReason });
  if (!user.emailVerifiedAt) throw new DomainError("EMAIL_UNVERIFIED", "Confirmez votre adresse e-mail pour vous connecter", 403);
}

async function finishLogin(ctx: Context, user: User, origin: Origin): Promise<LoginResult> {
  if (user.mfaEnabledAt) {
    return { kind: "mfa", challenge: await issueToken(ctx.db, ctx.now(), user.id, "MFA_CHALLENGE", 5 * 60_000) };
  }
  return { kind: "session", session: await openSession(ctx, user, origin) };
}

async function checkSecondFactor(ctx: Context, user: User, code: string): Promise<boolean> {
  if (!user.mfaSecretEnc) return false;
  const normalized = code.replace(/\s|-/g, "");
  const counter = verifyTotp(ctx.cipher.decrypt(user.mfaSecretEnc), normalized, ctx.now().getTime());
  // Un code intercepté reste valable 90 secondes : on refuse donc sa réutilisation.
  if (counter !== null) return ctx.store.claim(`totp:${user.id}:${counter}`, 120);
  const hash = sha256Hex(`recovery:${user.id}:${normalized.toUpperCase()}`);
  if (!user.mfaRecoveryHashes.includes(hash)) return false;
  const left = user.mfaRecoveryHashes.filter((item) => item !== hash);
  const used = await ctx.db.user.updateMany({ where: { id: user.id, mfaRecoveryHashes: { has: hash } }, data: { mfaRecoveryHashes: left } });
  return used.count === 1;
}

export async function completeMfa(ctx: Context, input: { challenge: string; code: string }, origin: Origin): Promise<SessionResult> {
  const tokenHash = sha256Hex(`MFA_CHALLENGE:${input.challenge}`);
  const token = await ctx.db.authToken.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!token || token.usedAt || token.expiresAt <= ctx.now() || token.attempts >= 5) throw new DomainError("CHALLENGE_EXPIRED", "Reprenez la connexion", 410);
  await ctx.db.authToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } });
  if (!(await checkSecondFactor(ctx, token.user, input.code))) {
    await securityEvent(ctx.db, "MFA_FAILED", token.userId, origin, undefined, "WARNING");
    throw new DomainError("INVALID_CODE", "Code incorrect", 401, { field: "code" });
  }
  await ctx.db.authToken.update({ where: { id: token.id }, data: { usedAt: ctx.now() } });
  assertCanSignIn(token.user);
  return openSession(ctx, token.user, origin, { mfa: true });
}

/**
 * Exigée avant une action sensible (CDC 4.5, protection contre le
 * détournement de session) : le code de double authentification s'il est
 * actif, sinon le mot de passe, sinon (compte ouvert par Google, sans l'un ni
 * l'autre) un code envoyé à l'adresse du compte. Sans ce dernier cas, une
 * session volée suffirait à ajouter un moyen de retrait.
 */
export async function reauthenticate(ctx: Context, user: User, input: { password?: string; code?: string }): Promise<void> {
  await enforceLimit(ctx.store, "reauth", user.id, 10, 900);
  if (user.mfaEnabledAt) {
    if (!input.code) throw new DomainError("CODE_REQUIRED", "Saisissez votre code de double authentification", 401, { field: "code" });
    if (!(await checkSecondFactor(ctx, user, input.code))) throw new DomainError("INVALID_CODE", "Code incorrect", 401, { field: "code" });
    return;
  }
  if (user.passwordHash) {
    if (!input.password) throw new DomainError("PASSWORD_REQUIRED", "Saisissez votre mot de passe", 401, { field: "password" });
    if (!(await verifyPassword(input.password, user.passwordHash)).valid) throw new DomainError("WRONG_PASSWORD", "Mot de passe incorrect", 401, { field: "password" });
    return;
  }
  const code = input.code?.replace(/\s/g, "");
  if (!code) throw new DomainError("EMAIL_CODE_REQUIRED", "Demandez puis saisissez le code envoyé à votre adresse e-mail", 401, { field: "code" });
  const key = `reauth-code:${user.id}`;
  const expected = await ctx.store.get<string>(key);
  if (!expected || expected !== sha256Hex(`reauth:${user.id}:${code}`)) throw new DomainError("INVALID_CODE", "Code incorrect ou expiré", 401, { field: "code" });
  // Un code ne sert qu'une fois.
  await ctx.store.delete(key);
}

/** Envoie le code de confirmation d'un compte sans mot de passe ni double authentification. Valable dix minutes. */
export async function sendReauthCode(ctx: Context, user: User): Promise<void> {
  if (user.mfaEnabledAt || user.passwordHash) throw conflict("REAUTH_CODE_UNNEEDED", "Confirmez avec votre mot de passe ou votre code de double authentification");
  await enforceLimit(ctx.store, "reauth-code", user.id, 5, 3600);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await ctx.store.set(`reauth-code:${user.id}`, sha256Hex(`reauth:${user.id}:${code}`), 600);
  await queueEmail(ctx, { userId: user.id, to: user.email, locale: user.locale, template: "REAUTH_CODE", params: { code } });
}

// --- Mot de passe -----------------------------------------------------------

export async function forgotPassword(ctx: Context, input: { email: string; captchaToken?: string }, origin: Origin): Promise<void> {
  await enforceLimit(ctx.store, "forgot-ip", origin.ip ?? "?", 10, 3600);
  await verifyCaptcha(ctx, input.captchaToken, origin.ip);
  const user = await ctx.db.user.findUnique({ where: { email: input.email } });
  if (!user || user.status === "DELETED" || user.status === "BANNED") return;
  if ((await ctx.store.increment(`rate:forgot:${user.id}`, 3600)) > 4) return;
  const token = await issueToken(ctx.db, ctx.now(), user.id, "PASSWORD_RESET", 3_600_000);
  await securityEvent(ctx.db, "PASSWORD_RESET_REQUESTED", user.id, origin);
  await queueEmail(ctx, { userId: user.id, to: user.email, locale: user.locale, template: "RESET_PASSWORD", params: {}, link: `/reset-password?token=${token}` });
}

async function applyPassword(ctx: Context, tx: DatabaseTx, user: User, password: string, origin: Origin, event: string): Promise<void> {
  const now = ctx.now();
  const hours = await ctx.settings.get("withdrawals.passwordCooldownHours");
  await tx.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(password), passwordChangedAt: now, withdrawalsLockedUntil: new Date(now.getTime() + hours * 3_600_000) },
  });
  await securityEvent(tx, event, user.id, origin, undefined, "WARNING");
}

export async function resetPassword(ctx: Context, input: { token: string; password: string }, origin: Origin): Promise<void> {
  await enforceLimit(ctx.store, "reset-ip", origin.ip ?? "?", 20, 3600);
  const user = await ctx.db.$transaction(async (tx) => {
    const token = await consumeToken(tx, ctx.now(), "PASSWORD_RESET", input.token);
    const owner = await tx.user.findUniqueOrThrow({ where: { id: token.userId } });
    await applyPassword(ctx, tx, owner, input.password, origin, "PASSWORD_RESET");
    // Recevoir ce lien prouve la possession de l'adresse.
    if (!owner.emailVerifiedAt) await tx.user.update({ where: { id: owner.id }, data: { emailVerifiedAt: ctx.now(), status: owner.status === "PENDING" ? "ACTIVE" : owner.status } });
    return owner;
  });
  await revokeSessions(ctx, user.id, { reason: "PASSWORD_RESET" });
  await ctx.store.delete(`login-fail:${user.email}`);
  await notify(ctx, { userId: user.id, type: "SECURITY_PASSWORD_CHANGED", params: {}, link: "/app/support" });
}

const PASSWORD_CODE_TTL = 600;
const passwordCodeKey = (userId: string) => `password-code:${userId}`;
// La preuve est liée à la session qui l'a obtenue : une autre session du même
// compte, peut-être volée, ne peut pas s'en servir.
const passwordProofKey = (userId: string, sessionId: string) => `password-proof:${userId}:${sessionId}`;

/**
 * Changement de mot de passe en trois temps depuis les paramètres : un code
 * part à l'adresse du compte, il est vérifié, puis le nouveau mot de passe est
 * enregistré. La preuve est la même que celle de la réinitialisation par
 * e-mail, que tout membre peut déjà demander : ce parcours n'ouvre aucune
 * porte de plus.
 */
export async function sendPasswordCode(ctx: Context, user: User): Promise<void> {
  await enforceLimit(ctx.store, "password-code", user.id, 5, 3600);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await ctx.store.set(passwordCodeKey(user.id), sha256Hex(`password:${user.id}:${code}`), PASSWORD_CODE_TTL);
  await queueEmail(ctx, { userId: user.id, to: user.email, locale: user.locale, template: "PASSWORD_CODE", params: { code } });
}

/** Vérifie le code et ouvre, pour cette session seulement, dix minutes pour choisir le mot de passe. */
export async function verifyPasswordCode(ctx: Context, user: User, sessionId: string, code: string): Promise<void> {
  // Un code à six chiffres se devine en un million d'essais : on en laisse dix par quart d'heure.
  await enforceLimit(ctx.store, "password-code-check", user.id, 10, 900);
  const key = passwordCodeKey(user.id);
  const expected = await ctx.store.get<string>(key);
  if (!expected || expected !== sha256Hex(`password:${user.id}:${code.replace(/\s/g, "")}`)) {
    throw new DomainError("INVALID_CODE", "Code incorrect ou expiré", 401, { field: "code" });
  }
  await ctx.store.delete(key);
  await ctx.store.set(passwordProofKey(user.id, sessionId), "1", PASSWORD_CODE_TTL);
}

export async function changePassword(ctx: Context, user: User, sessionId: string, input: { currentPassword?: string; password: string; code?: string }, origin: Origin): Promise<void> {
  await enforceLimit(ctx.store, "password-change", user.id, 10, 3600);
  const proof = passwordProofKey(user.id, sessionId);
  // Code e-mail déjà vérifié dans cette session : il tient lieu de mot de passe actuel.
  const proven = (await ctx.store.get<string>(proof)) === "1";
  if (!proven) {
    if (user.passwordHash && !(await verifyPassword(input.currentPassword ?? "", user.passwordHash)).valid) {
      throw new DomainError("WRONG_PASSWORD", "Mot de passe actuel incorrect", 401, { field: "currentPassword" });
    }
    // Premier mot de passe d'un compte Google : sans confirmation, une session
    // volée s'en servirait ensuite pour passer toute réauthentification.
    if (!user.passwordHash) await reauthenticate(ctx, user, { code: input.code });
  }
  await ctx.db.$transaction((tx) => applyPassword(ctx, tx, user, input.password, origin, "PASSWORD_CHANGED"));
  // La preuve ne sert qu'une fois.
  if (proven) await ctx.store.delete(proof);
  await revokeSessions(ctx, user.id, { except: sessionId, reason: "PASSWORD_CHANGED" });
  await notify(ctx, { userId: user.id, type: "SECURITY_PASSWORD_CHANGED", params: {}, link: "/app/support" });
}

// --- Double authentification ------------------------------------------------

export async function beginMfa(ctx: Context, user: User): Promise<{ secret: string; uri: string }> {
  if (user.mfaEnabledAt) throw conflict("MFA_ACTIVE", "La double authentification est déjà active");
  const secret = generateTotpSecret();
  await ctx.store.set(`mfa-setup:${user.id}`, ctx.cipher.encrypt(secret), 900);
  return { secret, uri: totpUri(secret, user.email) };
}

async function newRecoveryCodes(userId: string) {
  const codes = Array.from({ length: 10 }, () => `${randomCode(5)}-${randomCode(5)}`);
  return { codes, hashes: codes.map((code) => sha256Hex(`recovery:${userId}:${code.replace("-", "")}`)) };
}

export async function enableMfa(ctx: Context, user: User, sessionId: string, code: string, origin: Origin, confirm: { password?: string; emailCode?: string } = {}): Promise<{ recoveryCodes: string[] }> {
  await enforceLimit(ctx.store, "mfa-enable", user.id, 10, 900);
  // La double authentification devient ensuite la seule preuve demandée : elle
  // ne s'active donc qu'après la preuve actuelle (mot de passe ou code e-mail).
  await reauthenticate(ctx, user, { password: confirm.password, code: confirm.emailCode });
  const pending = await ctx.store.get<string>(`mfa-setup:${user.id}`);
  if (!pending) throw new DomainError("MFA_EXPIRED", "Recommencez la configuration", 410);
  if (verifyTotp(ctx.cipher.decrypt(pending), code.replace(/\s/g, ""), ctx.now().getTime()) === null) throw new DomainError("INVALID_CODE", "Code incorrect", 401, { field: "code" });
  const { codes, hashes } = await newRecoveryCodes(user.id);
  await ctx.db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { mfaSecretEnc: pending, mfaEnabledAt: ctx.now(), mfaRecoveryHashes: hashes } });
    await tx.userSession.update({ where: { id: sessionId }, data: { mfaVerifiedAt: ctx.now() } });
    await securityEvent(tx, "MFA_ENABLED", user.id, origin);
  });
  await ctx.store.delete(`mfa-setup:${user.id}`);
  await revokeSessions(ctx, user.id, { except: sessionId, reason: "MFA_ENABLED" });
  return { recoveryCodes: codes };
}

export async function disableMfa(ctx: Context, user: User, input: { password?: string; code?: string }, origin: Origin): Promise<void> {
  await reauthenticate(ctx, user, input);
  const staff = await ctx.db.userRole.count({ where: { userId: user.id, roleCode: { not: "USER" } } });
  if (staff && ctx.config.isStrict) throw new DomainError("MFA_MANDATORY", "La double authentification est obligatoire pour l'équipe", 403);
  const hours = await ctx.settings.get("withdrawals.passwordCooldownHours");
  await ctx.db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { mfaSecretEnc: null, mfaEnabledAt: null, mfaRecoveryHashes: [], withdrawalsLockedUntil: new Date(ctx.now().getTime() + hours * 3_600_000) } });
    await securityEvent(tx, "MFA_DISABLED", user.id, origin, undefined, "WARNING");
  });
}

// --- Google -----------------------------------------------------------------

interface GoogleIdentity {
  sub: string;
  email: string;
  firstName: string;
  lastName: string;
}

const googleRedirect = (ctx: Context) => `${ctx.config.WEB_URL}/api/v1/auth/google/callback`;

export async function googleStart(ctx: Context, locale: Locale): Promise<{ url: string; state: string }> {
  if (!ctx.config.GOOGLE_CLIENT_ID || !ctx.config.GOOGLE_CLIENT_SECRET) throw new DomainError("GOOGLE_DISABLED", "La connexion Google n'est pas configurée", 404);
  const state = randomToken(24);
  const nonce = randomToken(16);
  const verifier = randomToken(48);
  await ctx.store.set(`google:${state}`, { nonce, verifier, locale }, 600);
  const { createHash } = await import("node:crypto");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: ctx.config.GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirect(ctx),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), state };
}

export type GoogleOutcome = { kind: "login"; result: LoginResult; locale: Locale } | { kind: "signup"; ticket: string; locale: Locale };

export async function googleCallback(ctx: Context, input: { code: string; state: string }, origin: Origin): Promise<GoogleOutcome> {
  const pending = await ctx.store.get<{ nonce: string; verifier: string; locale: Locale }>(`google:${input.state}`);
  if (!pending) throw new DomainError("GOOGLE_EXPIRED", "La connexion Google a expiré", 410);
  await ctx.store.delete(`google:${input.state}`);
  const { data } = await ctx.http<{ id_token?: string }>("https://oauth2.googleapis.com/token", {
    method: "POST",
    form: { code: input.code, client_id: ctx.config.GOOGLE_CLIENT_ID!, client_secret: ctx.config.GOOGLE_CLIENT_SECRET!, redirect_uri: googleRedirect(ctx), grant_type: "authorization_code", code_verifier: pending.verifier },
  });
  // Le jeton vient directement de Google par TLS : OpenID Connect dispense alors
  // de vérifier sa signature, mais pas ses champs.
  const claims = JSON.parse(Buffer.from(data.id_token?.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  const issuer = String(claims.iss);
  if (claims.aud !== ctx.config.GOOGLE_CLIENT_ID || !["https://accounts.google.com", "accounts.google.com"].includes(issuer) || claims.nonce !== pending.nonce || Number(claims.exp) * 1000 < Date.now()) {
    throw new DomainError("GOOGLE_INVALID", "Réponse de Google refusée", 401);
  }
  if (claims.email_verified !== true) throw new DomainError("GOOGLE_UNVERIFIED", "Votre adresse Google n'est pas vérifiée", 403);
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const identity: GoogleIdentity = { sub: text(claims.sub), email: text(claims.email).toLowerCase(), firstName: text(claims.given_name).slice(0, 80), lastName: text(claims.family_name).slice(0, 80) };

  const linked = (await ctx.db.user.findUnique({ where: { googleId: identity.sub } })) ?? (await ctx.db.user.findUnique({ where: { email: identity.email } }));
  if (linked) {
    if (linked.status === "BANNED" || linked.status === "DELETED") assertCanSignIn({ ...linked, status: "BANNED" });
    // Un compte jamais confirmé a pu être créé par un tiers avec cette adresse :
    // son mot de passe est écarté au moment où le vrai titulaire se présente.
    const takeover = !linked.emailVerifiedAt;
    const user = await ctx.db.user.update({
      where: { id: linked.id },
      data: { googleId: identity.sub, ...(takeover ? { emailVerifiedAt: ctx.now(), status: "ACTIVE", passwordHash: null } : {}) },
    });
    return { kind: "login", result: await finishLogin(ctx, user, origin), locale: pending.locale };
  }
  const ticket = randomToken();
  await ctx.store.set(`google-signup:${ticket}`, identity, 1800);
  return { kind: "signup", ticket, locale: pending.locale };
}

/** Google ne fournit ni le pays, ni l'âge, ni l'accord : on les demande avant de créer le compte. */
export async function googleComplete(ctx: Context, input: { ticket: string; country: string; birthDate: string; locale: Locale; referralCode?: string }, origin: Origin): Promise<SessionResult> {
  const identity = await ctx.store.get<GoogleIdentity>(`google-signup:${input.ticket}`);
  if (!identity) throw new DomainError("GOOGLE_EXPIRED", "Recommencez la connexion avec Google", 410);
  await assertSignupAllowed(ctx, { email: identity.email, country: input.country, birthDate: input.birthDate }, origin);
  let user: User;
  try {
    user = await ctx.db.$transaction((tx) =>
      createAccount(ctx, tx, { ...input, email: identity.email, googleId: identity.sub, firstName: identity.firstName || identity.email.split("@")[0], lastName: identity.lastName || "-", passwordHash: null, emailVerified: true }, origin),
    );
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("ACCOUNT_EXISTS", "Ce compte existe déjà, connectez-vous");
    throw error;
  }
  await ctx.store.delete(`google-signup:${input.ticket}`);
  await notify(ctx, { userId: user.id, type: "WELCOME", params: { name: identity.firstName }, link: "/app/missions", dedupeKey: `welcome:${user.id}` });
  return openSession(ctx, user, origin);
}

export { consumeToken, issueToken };

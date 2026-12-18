import { securityEvent, type Context, type Origin } from "../platform/context.js";
import { DomainError, notFound } from "../platform/errors.js";
import { revokeSessions } from "./auth.js";

/** Sessions ouvertes, pour la page Sécurité (CDC 4.5). */
export async function listSessions(ctx: Context, userId: string, currentId: string) {
  const sessions = await ctx.db.userSession.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: ctx.now() } },
    orderBy: { lastSeenAt: "desc" },
    take: 50,
    select: { id: true, deviceId: true, country: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true, mfaVerifiedAt: true },
  });
  const devices = await ctx.db.userDevice.findMany({ where: { id: { in: sessions.flatMap((item) => (item.deviceId ? [item.deviceId] : [])) } }, select: { id: true, label: true } });
  const labels = new Map(devices.map((device) => [device.id, device.label]));
  return sessions.map(({ userAgent: _agent, ...session }) => ({ ...session, device: (session.deviceId && labels.get(session.deviceId)) || null, current: session.id === currentId, mfa: Boolean(session.mfaVerifiedAt) }));
}

export async function revokeSession(ctx: Context, userId: string, sessionId: string, origin: Origin): Promise<void> {
  const count = await revokeSessions(ctx, userId, { only: sessionId, reason: "USER_REVOKED" });
  if (count === 0) throw notFound("Session");
  await securityEvent(ctx.db, "SESSION_REVOKED", userId, origin);
}

export async function revokeOtherSessions(ctx: Context, userId: string, currentId: string, origin: Origin): Promise<{ count: number }> {
  const count = await revokeSessions(ctx, userId, { except: currentId, reason: "USER_REVOKED_OTHERS" });
  await securityEvent(ctx.db, "SESSIONS_REVOKED", userId, origin, { count });
  return { count };
}

export async function listDevices(ctx: Context, userId: string) {
  return ctx.db.userDevice.findMany({
    where: { userId },
    orderBy: { lastSeenAt: "desc" },
    take: 50,
    select: { id: true, label: true, lastCountry: true, firstSeenAt: true, lastSeenAt: true, blockedAt: true },
  });
}

/**
 * Bloquer un appareil ferme ses sessions et l'empêche de se reconnecter, même
 * avec le bon mot de passe : c'est la réponse à un téléphone perdu ou volé.
 */
export async function blockDevice(ctx: Context, userId: string, deviceId: string, currentSessionId: string, origin: Origin): Promise<void> {
  const device = await ctx.db.userDevice.findFirst({ where: { id: deviceId, userId } });
  if (!device) throw notFound("Appareil");
  const current = await ctx.db.userSession.findUnique({ where: { id: currentSessionId }, select: { deviceId: true } });
  if (current?.deviceId === deviceId) throw new DomainError("CURRENT_DEVICE", "Vous ne pouvez pas bloquer l'appareil que vous utilisez", 409);
  await ctx.db.$transaction(async (tx) => {
    await tx.userDevice.update({ where: { id: deviceId }, data: { blockedAt: ctx.now() } });
    await tx.userSession.updateMany({ where: { userId, deviceId, revokedAt: null }, data: { revokedAt: ctx.now(), revokedReason: "DEVICE_BLOCKED" } });
    await securityEvent(tx, "DEVICE_BLOCKED", userId, origin, { device: device.label }, "WARNING");
  });
}

export async function unblockDevice(ctx: Context, userId: string, deviceId: string, origin: Origin): Promise<void> {
  const { count } = await ctx.db.userDevice.updateMany({ where: { id: deviceId, userId }, data: { blockedAt: null } });
  if (count === 0) throw notFound("Appareil");
  await securityEvent(ctx.db, "DEVICE_UNBLOCKED", userId, origin);
}

/** Journal de connexion visible par le titulaire : il y reconnaît ce qu'il n'a pas fait. */
export async function securityLog(ctx: Context, userId: string, query: { page: number; perPage: number }) {
  const where = { userId };
  const [items, total] = await Promise.all([
    ctx.db.securityEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage, select: { id: true, type: true, severity: true, country: true, ip: true, createdAt: true, details: true } }),
    ctx.db.securityEvent.count({ where }),
  ]);
  return { items, total, page: query.page, perPage: query.perPage };
}

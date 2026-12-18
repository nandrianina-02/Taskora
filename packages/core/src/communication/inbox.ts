import type { pushSubscriptionSchema, z } from "@taskora/validation";
import type { Context } from "../platform/context.js";
import { notFound } from "../platform/errors.js";
import { enforceLimit } from "../platform/store.js";

const FIELDS = { id: true, type: true, params: true, link: true, readAt: true, createdAt: true } as const;

/** Notifications internes (CDC 14.1). Le texte est composé par l'interface à partir du type et des paramètres. */
export async function listNotifications(ctx: Context, userId: string, query: { page: number; perPage: number; unread?: boolean }) {
  const where = { userId, ...(query.unread ? { readAt: null } : {}) };
  const [items, total, unread] = await Promise.all([
    ctx.db.notification.findMany({ where, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.perPage, take: query.perPage, select: FIELDS }),
    ctx.db.notification.count({ where }),
    ctx.db.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { items, total, unread, page: query.page, perPage: query.perPage };
}

export async function unreadCount(ctx: Context, userId: string): Promise<number> {
  return ctx.db.notification.count({ where: { userId, readAt: null } });
}

export async function markRead(ctx: Context, userId: string, id: string): Promise<void> {
  // Le filtre sur le titulaire empêche de lire ou marquer la notification d'autrui.
  const notification = await ctx.db.notification.findFirst({ where: { id, userId }, select: { id: true, readAt: true } });
  if (!notification) throw notFound("Notification");
  if (!notification.readAt) await ctx.db.notification.update({ where: { id }, data: { readAt: ctx.now() } });
}

export async function markAllRead(ctx: Context, userId: string): Promise<{ count: number }> {
  return ctx.db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: ctx.now() } });
}

/**
 * Abonnement aux notifications push (CDC 14.3). Un même navigateur peut changer
 * de titulaire : l'adresse d'envoi est donc rattachée au dernier compte connecté.
 */
export async function savePushSubscription(ctx: Context, userId: string, input: z.output<typeof pushSubscriptionSchema>): Promise<void> {
  await enforceLimit(ctx.store, "push-subscribe", userId, 20, 3600);
  const data = { userId, p256dh: input.keys.p256dh, auth: input.keys.auth };
  await ctx.db.pushSubscription.upsert({ where: { endpoint: input.endpoint }, create: { endpoint: input.endpoint, ...data }, update: data });
  // Au-delà de dix navigateurs, les plus anciens abonnements sont abandonnés.
  const extra = await ctx.db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: 10, select: { id: true } });
  if (extra.length) await ctx.db.pushSubscription.deleteMany({ where: { id: { in: extra.map((item) => item.id) } } });
}

export async function removePushSubscription(ctx: Context, userId: string, endpoint: string): Promise<void> {
  await ctx.db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}

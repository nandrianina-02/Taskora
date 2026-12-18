import { createHmac, randomUUID } from "node:crypto";
import { createDatabase, seedReferenceData, type User } from "@taskora/database";
import { createContext, jobs, loadConfig, messages, auth, conversions, partners, sync, QUEUES, type Actor, type Context } from "@taskora/core";
import { PERMISSION_CODES, parseUsd } from "@taskora/shared";

export const TEST_ENV = {
  APP_ENV: "test",
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://taskora@127.0.0.1:5544/taskora_test",
  SESSION_SECRET: "session-secret-de-test-0123456789abcdef",
  HASH_SECRET: "hash-secret-de-test-0123456789abcdefghij",
  ENCRYPTION_KEYS: `t1:${Buffer.alloc(32, 7).toString("base64")}`,
  LOG_LEVEL: process.env.LOG_LEVEL ?? "silent",
  LOCAL_STORAGE_DIR: ".local/test-files",
  WEB_URL: "http://localhost:3000",
  API_URL: "http://localhost:4000",
};

export interface TestContext extends Context {
  clock: { advance(days: number): void; reset(): void };
}

let counter = 0;

export async function testContext(env: Record<string, string> = {}): Promise<TestContext> {
  const config = loadConfig({ ...TEST_ENV, ...env } as NodeJS.ProcessEnv);
  let offset = 0;
  const context = createContext(config, "tests", { db: createDatabase(config.DATABASE_URL, { max: 20 }), now: () => new Date(Date.now() + offset) });
  await seedReferenceData(context.db);
  for (const queue of QUEUES) context.queue.work(queue, (name, payload) => jobs.handleJob(context, name, payload), 1);
  return Object.assign(context, {
    clock: {
      advance(days: number) {
        offset += days * 86_400_000;
      },
      reset() {
        offset = 0;
      },
    },
  });
}

export const origin = (index = 0) => ({ ip: `203.0.113.${(index % 250) + 1}`, country: "MG", userAgent: "Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile", deviceId: randomUUID() });

export async function createMember(ctx: TestContext, options: { country?: string; referralCode?: string; ageDays?: number; deviceId?: string } = {}): Promise<User> {
  counter += 1;
  const email = `membre-${counter}-${randomUUID().slice(0, 8)}@exemple.mg`;
  const from = { ...origin(counter), ...(options.deviceId ? { deviceId: options.deviceId } : {}) };
  await auth.register(
    ctx,
    { firstName: "Soa", lastName: "Rakoto", email, password: "un-mot-de-passe-long", country: options.country ?? "MG", locale: "fr", birthDate: "1995-04-12", referralCode: options.referralCode, acceptTerms: true, acceptPrivacy: true },
    from,
  );
  await ctx.queue.idle();
  const message = messages.outbox.findLast((item) => item.to === email);
  const token = /token=([\w-]+)/.exec(message?.text ?? "")?.[1];
  if (!token) throw new Error("Aucun lien de confirmation reçu");
  await auth.verifyEmail(ctx, token, from);
  await ctx.queue.idle();
  const age = options.ageDays ?? 30;
  return ctx.db.user.update({ where: { email }, data: { createdAt: new Date(Date.now() - age * 86_400_000) } });
}

export async function createStaff(ctx: TestContext, role = "ADMIN"): Promise<Actor> {
  const user = await createMember(ctx);
  await ctx.db.userRole.create({ data: { userId: user.id, roleCode: role } });
  const permissions = await ctx.db.rolePermission.findMany({ where: { roleCode: role } });
  return { id: user.id, roles: ["USER", role], permissions: new Set(permissions.map((item) => item.permissionCode)), mfa: true };
}

export const superActor = (id: string): Actor => ({ id, roles: ["ADMIN"], permissions: new Set(PERMISSION_CODES), mfa: true });

export const SANDBOX_SECRET = "secret-du-bac-a-sable";

export async function createSandboxPartner(ctx: TestContext, options: { holdDays?: number; offers?: unknown[] } = {}) {
  const existing = await ctx.db.partner.findUnique({ where: { slug: "bac-a-sable" } });
  const admin = superActor((await createStaff(ctx)).id);
  if (existing) {
    await ctx.db.partner.update({ where: { id: existing.id }, data: { holdDays: options.holdDays ?? 7 } });
    return existing;
  }
  const offers = options.offers ?? [
    { externalId: "enquete-1", category: "SURVEY", title: "Enquête sur les transports", description: "Vos trajets quotidiens.", payoutMicros: "1000000", countries: ["MG", "FR"], devices: [], minutes: 10, launchUrl: "https://example.com/a" },
    { externalId: "jeu-1", category: "APP_GAME", title: "Jeu de gestion", description: "Atteindre le niveau 10.", payoutMicros: "4000000", countries: ["*"], devices: ["android"], minutes: 120, launchUrl: "https://example.com/b", goals: [{ id: "niveau-5", name: "Niveau 5", payoutMicros: "1000000" }, { id: "niveau-10", name: "Niveau 10", payoutMicros: "3000000" }] },
    { externalId: "france-1", category: "SPONSORED", title: "Réservé à la France", description: "Offre française.", payoutMicros: "2000000", countries: ["FR"], devices: [], minutes: 5, launchUrl: "https://example.com/c" },
  ];
  const partner = await partners.createPartner(
    ctx,
    { slug: "bac-a-sable", adapter: "sandbox", name: "Bac à sable", syncIntervalMinutes: 60, holdDays: options.holdDays ?? 7, allCountries: true, countries: [], categories: ["SURVEY", "APP_GAME", "SPONSORED"], allowedIps: [], settings: {} },
    admin,
  );
  await partners.setCredentials(ctx, partner.id, { secret: SANDBOX_SECRET }, admin);
  await ctx.db.partner.update({ where: { id: partner.id }, data: { status: "ACTIVE", settings: { offers: JSON.stringify(offers) } } });
  await sync.syncPartner(ctx, partner.id);
  return ctx.db.partner.findUniqueOrThrow({ where: { id: partner.id } });
}

/** Notification signée, telle que le partenaire l'enverrait. */
export function signedUrl(ctx: TestContext, params: Record<string, string>, secret = SANDBOX_SECRET): string {
  const base = `${ctx.config.API_URL}/api/v1/webhooks/bac-a-sable?${new URLSearchParams(params)}`;
  return `${base}&sig=${createHmac("sha256", secret).update(base).digest("hex")}`;
}

export async function sendPostback(ctx: TestContext, params: Record<string, string>, secret?: string) {
  const rawUrl = signedUrl(ctx, params, secret);
  const url = new URL(rawUrl);
  const answer = await conversions.receiveWebhook(ctx, { slug: "bac-a-sable", method: "GET", rawQuery: url.search, query: Object.fromEntries(url.searchParams), headers: {}, rawBody: "", ip: "198.51.100.7" });
  await ctx.queue.idle();
  return answer;
}

/** Crédite un membre par le chemin normal : démarrage, notification, délai, libération. */
export async function earn(ctx: TestContext, user: User, usd: string): Promise<void> {
  const { catalog, credentials, rewards } = await import("@taskora/core");
  const partner = await ctx.db.partner.findUniqueOrThrow({ where: { slug: "bac-a-sable" } });
  const offer = await ctx.db.offer.findFirstOrThrow({ where: { partnerId: partner.id, externalId: "enquete-1" } });
  await ctx.db.userOffer.deleteMany({ where: { userId: user.id, offerId: offer.id } });
  await catalog.startOffer(ctx, { user, staff: false }, offer.id, origin(), "fr");
  const click = await ctx.db.offerClick.findFirstOrThrow({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  await ctx.db.offerClick.update({ where: { id: click.id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
  const tx = randomUUID();
  await sendPostback(ctx, { tx, user: await credentials.partnerUserRef(ctx, partner.id, user.id), click: click.id, offer: "enquete-1", usd });
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { conversion: { externalId: tx } } });
  await rewards.releaseReward(ctx, reward.id);
}

export async function openChannel(ctx: TestContext, code: string, options: { automatic?: boolean; min?: string; max?: string } = {}): Promise<void> {
  await ctx.db.payoutChannel.update({
    where: { code },
    data: { enabled: true, operationalConfirmedAt: new Date(), provider: options.automatic === false ? "manual" : "sandbox", mode: options.automatic === false ? "MANUAL" : "AUTOMATIC", minMicros: parseUsd(options.min ?? "1"), maxMicros: parseUsd(options.max ?? "500"), dailyMaxMicros: parseUsd("5000"), monthlyMaxMicros: parseUsd("5000"), feeFixedMicros: parseUsd("0.10"), feeBps: 100 },
  });
  await ctx.db.exchangeRate.create({ data: { quote: "MGA", rate: "4500.5", source: "test" } });
}

export const quiet = async (ctx: TestContext): Promise<void> => {
  await ctx.queue.idle();
  await ctx.queue.close();
  await ctx.db.$disconnect();
};

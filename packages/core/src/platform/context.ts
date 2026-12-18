import { createDatabase, type AnyDatabase, type Database, type DatabaseTx, type Prisma } from "@taskora/database";
import { createAdapterRegistry, type AdapterRegistry } from "@taskora/partner-engine";
import { createProviderRegistry, type ProviderRegistry } from "@taskora/payment-engine";
import { httpClient, type HttpClient } from "@taskora/shared";
import { pino, type Logger } from "pino";
import type { Config } from "./config.js";
import { createCipher, type Cipher } from "./crypto.js";
import { createBullQueue, createInlineQueue, type JobQueue } from "./queue.js";
import { createSettings, type Settings } from "./settings.js";
import { createStorage, type Storage } from "./storage.js";
import { createMemoryStore, createRedisStore, type Store } from "./store.js";

/**
 * Tout ce dont les règles métier ont besoin, réuni en un objet explicite. Les
 * fonctions du domaine le reçoivent en premier argument : aucune ne dépend de
 * NestJS, et les tests fournissent leurs propres versions.
 */
export interface Context {
  config: Config;
  db: Database;
  logger: Logger;
  cipher: Cipher;
  settings: Settings;
  queue: JobQueue;
  store: Store;
  storage: Storage;
  partners: AdapterRegistry;
  payouts: ProviderRegistry;
  http: HttpClient;
  now(): Date;
}

/** D'où vient une action : conservé dans les journaux. */
export interface Origin {
  ip?: string;
  country?: string;
  userAgent?: string;
  deviceId?: string;
  requestId?: string;
}

export interface Actor extends Origin {
  id: string;
  permissions: ReadonlySet<string>;
  roles: readonly string[];
  mfa: boolean;
}

export function createLogger(config: Config, service: string): Logger {
  return pino({
    level: config.LOG_LEVEL,
    base: { service, env: config.APP_ENV },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: ["*.password", "*.token", "*.secret", "*.authorization", "*.cookie", "headers.authorization", "headers.cookie", "*.destination", "*.code"],
      censor: "[masqué]",
    },
  });
}

export function createContext(config: Config, service: string, overrides: Partial<Context> = {}): Context {
  const logger = overrides.logger ?? createLogger(config, service);
  const db = overrides.db ?? createDatabase(config.DATABASE_URL, { max: config.DATABASE_POOL });
  return {
    config,
    logger,
    db,
    cipher: createCipher(config.ENCRYPTION_KEYS, config.HASH_SECRET),
    settings: createSettings(db),
    queue: overrides.queue ?? (config.inlineJobs || !config.REDIS_URL ? createInlineQueue(logger) : createBullQueue(config.REDIS_URL, logger)),
    store: overrides.store ?? (config.REDIS_URL && !config.inlineJobs ? createRedisStore(config.REDIS_URL, logger) : createMemoryStore()),
    storage: createStorage(config),
    partners: createAdapterRegistry({ allowSandbox: config.sandbox }),
    payouts: createProviderRegistry({
      paypal: { clientId: config.PAYPAL_CLIENT_ID, clientSecret: config.PAYPAL_CLIENT_SECRET, webhookId: config.PAYPAL_WEBHOOK_ID, live: config.PAYPAL_LIVE },
      airtel: {
        clientId: config.AIRTEL_CLIENT_ID,
        clientSecret: config.AIRTEL_CLIENT_SECRET,
        pin: config.AIRTEL_PIN,
        publicKey: config.AIRTEL_PUBLIC_KEY?.replaceAll("\\n", "\n"),
        country: "MG",
        live: config.AIRTEL_LIVE,
        confirmed: config.AIRTEL_CONFIRMED,
      },
      sandboxSecret: config.sandbox ? config.HASH_SECRET : undefined,
    }),
    http: httpClient,
    now: () => new Date(),
    ...overrides,
  };
}

export async function closeContext(context: Context): Promise<void> {
  await context.queue.close();
  await context.store.close();
  await context.db.$disconnect();
}

/** Les bigint n'existent pas en JSON : on les écrit en chaîne, sans perte. */
export function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null, (_key, item: unknown) => (typeof item === "bigint" ? item.toString() : item))) as Prisma.InputJsonValue;
}

export interface AuditInput {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string;
  origin?: Origin;
}

/** Écrit dans la même transaction que l'action : l'une n'existe pas sans l'autre. */
export async function audit(tx: AnyDatabase, input: AuditInput): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      before: input.before === undefined ? undefined : toJson(input.before),
      after: input.after === undefined ? undefined : toJson(input.after),
      reason: input.reason,
      ip: input.origin?.ip,
      requestId: input.origin?.requestId,
    },
  });
}

export async function securityEvent(tx: AnyDatabase, type: string, userId: string | null, origin: Origin, details?: unknown, severity: "INFO" | "WARNING" | "ALERT" = "INFO"): Promise<void> {
  await tx.securityEvent.create({
    data: {
      type,
      userId,
      severity,
      ip: origin.ip,
      country: origin.country,
      userAgent: origin.userAgent?.slice(0, 400),
      details: details === undefined ? undefined : toJson(details),
    },
  });
}

/** Verrou de ligne : deux actions simultanées sur un même objet se suivent. */
export async function lockRow(tx: DatabaseTx, table: "users" | "conversions" | "rewards" | "withdrawals" | "manual_tasks" | "financial_adjustments" | "campaigns" | "referrals" | "wallets", id: string): Promise<boolean> {
  const rows = await tx.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM ${table} WHERE id = $1 FOR UPDATE`, id);
  return rows.length > 0;
}

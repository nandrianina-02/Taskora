import { Redis } from "ioredis";
import type { Logger } from "pino";
import { DomainError } from "./errors.js";

/** Mémoire courte partagée : compteurs de débit et caches de quelques minutes. */
export interface Store {
  increment(key: string, windowSeconds: number): Promise<number>;
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** Vrai si la clé n'existait pas. Sert aux verrous et à l'anti-rejeu. */
  claim(key: string, ttlSeconds: number): Promise<boolean>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export function createRedisStore(url: string, logger: Logger): Store {
  const redis = new Redis(url, { maxRetriesPerRequest: 2, keyPrefix: "taskora:kv:" });
  redis.on("error", (error) => logger.error({ err: error }, "Redis injoignable"));
  return {
    async increment(key, windowSeconds) {
      // SET NX puis INCR : la fenêtre démarre au premier appel et ne se prolonge pas.
      const result = await redis.multi().set(key, 0, "EX", windowSeconds, "NX").incr(key).exec();
      return Number(result?.[1]?.[1] ?? 1);
    },
    async get<T>(key: string) {
      const value = await redis.get(key);
      return value ? (JSON.parse(value) as T) : null;
    },
    async set(key, value, ttlSeconds) {
      await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    },
    async delete(key) {
      await redis.del(key);
    },
    claim: async (key, ttlSeconds) => (await redis.set(key, "1", "EX", ttlSeconds, "NX")) === "OK",
    ping: async () => (await redis.ping()) === "PONG",
    async close() {
      redis.disconnect();
    },
  };
}

export function createMemoryStore(): Store {
  const items = new Map<string, { value: unknown; expiresAt: number }>();
  const read = (key: string) => {
    const item = items.get(key);
    if (!item) return null;
    if (item.expiresAt <= Date.now()) {
      items.delete(key);
      return null;
    }
    return item;
  };
  const sweeper = setInterval(() => {
    for (const key of items.keys()) read(key);
  }, 60_000);
  sweeper.unref();
  return {
    async increment(key, windowSeconds) {
      const item = read(key);
      if (item) return (item.value = (item.value as number) + 1);
      items.set(key, { value: 1, expiresAt: Date.now() + windowSeconds * 1000 });
      return 1;
    },
    get: async <T>(key: string) => (read(key)?.value as T | undefined) ?? null,
    async set(key, value, ttlSeconds) {
      items.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    },
    async delete(key) {
      items.delete(key);
    },
    async claim(key, ttlSeconds) {
      if (read(key)) return false;
      items.set(key, { value: 1, expiresAt: Date.now() + ttlSeconds * 1000 });
      return true;
    },
    ping: async () => true,
    async close() {
      clearInterval(sweeper);
      items.clear();
    },
  };
}

export async function enforceLimit(store: Store, scope: string, identity: string, limit: number, windowSeconds: number): Promise<void> {
  const count = await store.increment(`rate:${scope}:${identity}`, windowSeconds);
  if (count > limit) {
    throw new DomainError("RATE_LIMITED", "Trop de tentatives, réessayez plus tard", 429, { retryAfter: windowSeconds });
  }
}

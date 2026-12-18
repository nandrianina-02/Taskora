import { Queue, Worker, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";

export const QUEUES = ["offers", "conversions", "payouts", "fraud", "notifications", "reports"] as const;
export type QueueName = (typeof QUEUES)[number];

export interface JobPayloads {
  "offers.sync": { partnerId: string };
  "conversions.webhook": { eventId: string };
  "payouts.send": { withdrawalId: string };
  "fraud.assess": { userId: string; trigger: string };
  "notifications.email": { emailLogId: string; params: Record<string, unknown>; link?: string };
  "notifications.push": { userId: string; type: string; params: Record<string, unknown>; link?: string };
  "reports.generate": { kind: string; period: string; format: string; actorId?: string };
  /** Tâche programmée, désignée par son nom (CDC 22). */
  "scheduled.run": { name: string };
}
export type JobName = keyof JobPayloads;

export type JobHandler = (name: JobName, payload: never) => Promise<unknown>;

export interface JobQueue {
  /**
   * Les traitements sont tous idempotents : jobId évite le travail en double,
   * mais la garantie réelle tient aux contraintes d'unicité en base.
   */
  add<N extends JobName>(queue: QueueName, name: N, payload: JobPayloads[N], options?: { jobId?: string; delayMs?: number }): Promise<void>;
  schedule(queue: QueueName, name: string, cron: string): Promise<void>;
  unschedule(queue: QueueName, name: string): Promise<void>;
  work(queue: QueueName, handler: JobHandler, concurrency: number): void;
  depth(): Promise<Record<string, { waiting: number; active: number; failed: number; delayed: number }>>;
  close(): Promise<void>;
  /** Attend la fin des tâches en cours. Utile aux tests et au mode intégré. */
  idle(): Promise<void>;
}

const JOB_DEFAULTS: JobsOptions = {
  attempts: 6,
  backoff: { type: "exponential", delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 2_000 },
  removeOnFail: { age: 14 * 24 * 3600 },
};

export function createBullQueue(redisUrl: string, logger: Logger): JobQueue {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: true });
  connection.on("error", (error) => logger.error({ err: error }, "Redis injoignable"));
  const prefix = "taskora";
  const queues = new Map<QueueName, Queue>();
  const workers: Worker[] = [];
  const queueOf = (name: QueueName): Queue => {
    let queue = queues.get(name);
    if (!queue) {
      queue = new Queue(name, { connection: connection as never, prefix, defaultJobOptions: JOB_DEFAULTS });
      queues.set(name, queue);
    }
    return queue;
  };
  return {
    async add(queue, name, payload, options = {}) {
      await queueOf(queue).add(name, payload, { jobId: options.jobId?.replaceAll(":", "-"), delay: options.delayMs });
    },
    async schedule(queue, name, cron) {
      await queueOf(queue).upsertJobScheduler(name, { pattern: cron, tz: "UTC" }, { name: "scheduled.run", data: { name }, opts: { attempts: 3 } });
    },
    async unschedule(queue, name) {
      await queueOf(queue).removeJobScheduler(name);
    },
    work(queue, handler, concurrency) {
      const worker = new Worker(queue, (job) => handler(job.name as JobName, job.data as never), {
        connection: connection.duplicate() as never,
        prefix,
        concurrency,
      });
      worker.on("failed", (job, error) => logger.error({ err: error, queue, job: job?.name, attempt: job?.attemptsMade }, "Tâche en échec"));
      worker.on("error", (error) => logger.error({ err: error, queue }, "Erreur de file"));
      workers.push(worker);
    },
    async depth() {
      const result: Record<string, { waiting: number; active: number; failed: number; delayed: number }> = {};
      for (const name of QUEUES) {
        const counts = await queueOf(name).getJobCounts("waiting", "active", "failed", "delayed");
        result[name] = { waiting: counts.waiting ?? 0, active: counts.active ?? 0, failed: counts.failed ?? 0, delayed: counts.delayed ?? 0 };
      }
      return result;
    },
    async idle() {},
    async close() {
      await Promise.all(workers.map((worker) => worker.close()));
      await Promise.all([...queues.values()].map((queue) => queue.close()));
      connection.disconnect();
    },
  };
}

/**
 * File intégrée au processus, pour développer sans Redis. Rien n'y survit à un
 * redémarrage ; c'est acceptable parce que les évènements importants sont déjà
 * en base et repris par les tâches programmées. Interdite hors développement.
 */
export function createInlineQueue(logger: Logger): JobQueue {
  const handlers = new Map<QueueName, JobHandler>();
  const running = new Set<Promise<void>>();
  const timers = new Set<NodeJS.Timeout>();
  const schedules = new Map<string, { queue: QueueName; everyMs: number; next: number }>();
  let closed = false;

  const execute = (queue: QueueName, name: JobName, payload: unknown, attempt = 1): void => {
    const handler = handlers.get(queue);
    if (!handler || closed) return;
    const task = (async () => {
      try {
        await handler(name, payload as never);
      } catch (error) {
        logger.error({ err: error, queue, job: name, attempt }, "Tâche en échec");
        if (attempt < 3 && !closed) {
          const timer = setTimeout(() => {
            timers.delete(timer);
            execute(queue, name, payload, attempt + 1);
          }, 500 * 2 ** attempt);
          timer.unref();
          timers.add(timer);
        }
      }
    })();
    running.add(task);
    void task.finally(() => running.delete(task));
  };

  const ticker = setInterval(() => {
    const now = Date.now();
    for (const [name, item] of schedules) {
      if (item.next > now) continue;
      item.next = now + item.everyMs;
      execute(item.queue, "scheduled.run", { name });
    }
  }, 10_000);
  ticker.unref();

  return {
    async add(queue, name, payload, options = {}) {
      // setImmediate laisse la transaction appelante se terminer avant la lecture.
      const timer = setTimeout(() => {
        timers.delete(timer);
        execute(queue, name, payload);
      }, options.delayMs ?? 0);
      timers.add(timer);
      if (options.delayMs) timer.unref();
    },
    async schedule(queue, name, cron) {
      const everyMs = roughInterval(cron);
      schedules.set(name, { queue, everyMs, next: Date.now() + Math.min(everyMs, 60_000) });
    },
    async unschedule(_queue, name) {
      schedules.delete(name);
    },
    work(queue, handler) {
      handlers.set(queue, handler);
    },
    depth: async () => ({}),
    async idle() {
      for (let quiet = 0; quiet < 3; ) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (running.size > 0) {
          await Promise.allSettled([...running]);
          quiet = 0;
        } else quiet += 1;
      }
    },
    async close() {
      closed = true;
      clearInterval(ticker);
      for (const timer of timers) clearTimeout(timer);
      await Promise.allSettled([...running]);
    },
  };
}

/** Approximation suffisante en développement : « toutes les N minutes » ou quotidien. */
function roughInterval(cron: string): number {
  const [minute = "*", hour = "*"] = cron.split(" ");
  const every = /^\*\/(\d+)$/;
  const minuteStep = every.exec(minute)?.[1];
  if (minuteStep) return Number(minuteStep) * 60_000;
  const hourStep = every.exec(hour)?.[1];
  if (hourStep) return Number(hourStep) * 3_600_000;
  if (hour === "*") return minute === "*" ? 60_000 : 3_600_000;
  return 24 * 3_600_000;
}

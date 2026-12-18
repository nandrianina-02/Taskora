import { closeContext, createContext } from "../platform/context.js";
import { loadConfig } from "../platform/config.js";
import { flushMonitoring, initMonitoring } from "../platform/monitoring.js";
import type { QueueName } from "../platform/queue.js";
import { startWorkers } from "./jobs.js";

/**
 * Point d'entrée commun des workers (CDC 18.3, 22). Chaque worker prend une ou
 * plusieurs files ; il peut tourner en plusieurs exemplaires, les tâches étant
 * idempotentes et les tâches programmées protégées par un verrou en base.
 */
export async function runWorker(service: string, queues: readonly QueueName[]): Promise<void> {
  const config = loadConfig();
  initMonitoring(config, service);
  if (config.inlineJobs) {
    // Sans Redis, l'API exécute déjà les tâches dans son propre processus.
    console.warn(`${service} : sans REDIS_URL, l'API exécute les tâches elle-même. Rien à faire ici.`);
    return;
  }
  const ctx = createContext(config, service);
  await startWorkers(ctx, queues);
  ctx.logger.info({ queues }, `${service} démarré`);

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    ctx.logger.info({ signal }, "Arrêt demandé : fin des tâches en cours");
    // Une tâche interrompue sera reprise : elles sont toutes rejouables sans doublon.
    const timer = setTimeout(() => process.exit(1), 30_000);
    try {
      await closeContext(ctx);
      await flushMonitoring();
    } finally {
      clearTimeout(timer);
      process.exit(0);
    }
  };
  process.on("SIGTERM", () => void stop("SIGTERM"));
  process.on("SIGINT", () => void stop("SIGINT"));
  process.on("unhandledRejection", (error) => ctx.logger.error({ err: error }, "Promesse rejetée sans traitement"));
}

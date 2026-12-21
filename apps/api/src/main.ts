import { closeContext, createContext, flushMonitoring, initMonitoring, jobs, loadConfig, QUEUES } from "@taskora/core";
import { createApp } from "./app.js";

const config = loadConfig();
initMonitoring(config, "api");
const ctx = createContext(config, "api");

// En développement sans Redis, l'API exécute aussi les tâches : un seul
// processus suffit pour essayer toute la chaîne. Hors développement, ce sont
// les workers dédiés qui s'en chargent (CDC 18.3).
if (config.inlineJobs) await jobs.startWorkers(ctx, QUEUES);

const app = await createApp(ctx);
await app.listen(config.API_PORT, config.API_HOST);
ctx.logger.info({ port: config.API_PORT, env: config.APP_ENV, inlineJobs: config.inlineJobs }, "API Taskora démarrée");

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  ctx.logger.info({ signal }, "Arrêt demandé : fin des requêtes en cours");
  const timer = setTimeout(() => process.exit(1), 15_000);
  try {
    await app.close();
    await closeContext(ctx);
    await flushMonitoring();
  } finally {
    clearTimeout(timer);
    process.exit(0);
  }
}
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));

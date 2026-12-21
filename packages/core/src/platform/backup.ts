import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Context } from "./context.js";

const run = promisify(execFile);

/**
 * Sauvegarde quotidienne lancée par les workers (CDC 27.2).
 *
 * Sert là où aucune tâche système ne peut tourner : sur Railway en formule
 * Hobby, les sauvegardes de volume sont réservées à Pro et chaque service de
 * plus compte dans un quota. Sur un hôte Docker, infrastructure/deployment/
 * backup.sh reste la voie prévue ; d'où l'activation explicite par
 * BACKUP_IN_WORKERS, pour ne jamais sauvegarder deux fois.
 *
 * Le travail lui-même reste dans scripts/backup.mjs (pg_dump, empreinte,
 * envoi, rotation) : une seule implémentation, testée par la restauration.
 */
export async function backupDatabase(ctx: Context): Promise<Record<string, unknown>> {
  const config = ctx.config;
  if (!config.BACKUP_IN_WORKERS) return { enabled: false };
  // La configuration refuse déjà BACKUP_IN_WORKERS sans bucket ; ce test sert le typage.
  if (!config.BACKUP_R2_BUCKET) throw new Error("BACKUP_R2_BUCKET manquant");

  const script = fileURLToPath(new URL("../../../../scripts/backup.mjs", import.meta.url));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BACKUP_R2_BUCKET: config.BACKUP_R2_BUCKET,
    // Un bucket à part a ses propres clés : une fuite de celles du stockage des
    // fichiers ne doit pas donner accès à la base entière.
    R2_ACCESS_KEY_ID: config.BACKUP_R2_ACCESS_KEY_ID ?? config.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: config.BACKUP_R2_SECRET_ACCESS_KEY ?? config.R2_SECRET_ACCESS_KEY,
    // Le disque du conteneur est éphémère : le fichier ne fait que transiter
    // avant l'envoi, la conservation se règle côté bucket.
    BACKUP_DIR: join(tmpdir(), "taskora-backups"),
    BACKUP_KEEP_DAYS: "1",
    BACKUP_R2_KEEP_DAYS: String(config.BACKUP_R2_KEEP_DAYS),
  };
  try {
    const { stdout } = await run(process.execPath, [script, "--label", "quotidienne"], { env, timeout: 50 * 60_000, maxBuffer: 1_048_576 });
    const lines = stdout.trim().split("\n");
    ctx.logger.info({ lines }, "Sauvegarde de la base terminée");
    return { enabled: true, copy: lines.find((line) => line.startsWith("Copie envoyée")) ?? null, summary: lines.find((line) => line.startsWith("Taille")) ?? null };
  } catch (error) {
    // stderr porte la raison réelle (pg_dump, bucket) : le message seul dirait juste « Command failed ».
    const detail = (error as { stderr?: string }).stderr?.trim().split("\n").slice(-5).join("\n");
    throw new Error(`Sauvegarde de la base en échec${detail ? ` : ${detail}` : ""}`, { cause: error });
  }
}

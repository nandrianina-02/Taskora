/**
 * Sauvegarde de la base (CDC 27.2).
 *
 *   npm run db:backup                 sauvegarde dans BACKUP_DIR (par défaut backups/)
 *   npm run db:backup -- --label avant-migration
 *   node scripts/backup.mjs --from backups/taskora-production-….dump
 *
 * Avec --from, le fichier existe déjà (produit par pg_dump dans le conteneur
 * de la base, voir infrastructure/deployment/backup.sh) : le script n'en fait
 * que la suite, empreinte, droits, copie distante et rotation. Les copies R2
 * plus vieilles que BACKUP_R2_KEEP_DAYS sont supprimées si cette durée est
 * donnée.
 *
 * Format personnalisé de pg_dump (compressé, restauration sélective possible),
 * empreinte SHA-256 à côté du fichier, copie vers R2 si BACKUP_R2_BUCKET est
 * défini, et suppression des copies locales plus vieilles que BACKUP_KEEP_DAYS.
 * Le fichier contient des données personnelles : il ne quitte jamais un
 * stockage chiffré et à accès restreint.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { pgBin } from "./pg-local.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
try {
  process.loadEnvFile(join(root, ".env"));
} catch {
  // Sur un serveur, les variables viennent de l'environnement.
}

const { values } = parseArgs({ options: { label: { type: "string", default: "" }, from: { type: "string" } } });
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url && !values.from) {
  console.error("DATABASE_URL manquante.");
  process.exit(1);
}
const environment = process.env.APP_ENV ?? "development";
const directory = resolve(root, process.env.BACKUP_DIR ?? "backups");
const keepDays = Number(process.env.BACKUP_KEEP_DAYS ?? 14);
mkdirSync(directory, { recursive: true, mode: 0o700 });

/** Les sauvegardes contiennent des données personnelles : lecture réservée au propriétaire. */
function restrict(path, mode) {
  try {
    chmodSync(path, mode);
  } catch (error) {
    // Sous Windows, les droits POSIX n'existent pas ; ailleurs, c'est une erreur.
    if (process.platform !== "win32") throw error;
  }
}
restrict(directory, 0o700);

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const label = values.label.replace(/[^\w-]/g, "").slice(0, 40);
const file = values.from ? resolve(values.from) : join(directory, `taskora-${environment}-${stamp}${label ? `-${label}` : ""}.dump`);

if (values.from) {
  if (!existsSync(file) || statSync(file).size === 0) {
    console.error(`Sauvegarde absente ou vide : ${file}`);
    process.exit(1);
  }
} else {
  const dump = process.env.PG_DUMP ?? (spawnSync("pg_dump", ["--version"], { stdio: "ignore" }).status === 0 ? "pg_dump" : pgBin("pg_dump"));
  console.log(`Sauvegarde vers ${file}`);
  const result = spawnSync(dump, ["--format=custom", "--compress=6", "--no-owner", "--no-privileges", `--file=${file}`, url], { stdio: "inherit" });
  if (result.status !== 0) {
    console.error("pg_dump a échoué : aucune sauvegarde n'a été produite.");
    process.exit(result.status ?? 1);
  }
}
const content = readFileSync(file);
const digest = createHash("sha256").update(content).digest("hex");
writeFileSync(`${file}.sha256`, `${digest}  ${file.split(/[\\/]/).pop()}\n`);
restrict(file, 0o600);
restrict(`${file}.sha256`, 0o600);
console.log(`Taille ${(content.length / 1_048_576).toFixed(1)} Mo, SHA-256 ${digest}`);

if (process.env.BACKUP_R2_BUCKET) {
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const client = new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "" },
  });
  const key = `${environment}/${file.split(/[\\/]/).pop()}`;
  await client.send(new PutObjectCommand({ Bucket: process.env.BACKUP_R2_BUCKET, Key: key, Body: content, ContentType: "application/octet-stream", Metadata: { sha256: digest } }));
  console.log(`Copie envoyée : r2://${process.env.BACKUP_R2_BUCKET}/${key}`);

  // Sans durée explicite, rien n'est effacé à distance : une règle de cycle de
  // vie sur le bucket peut s'en charger. La copie du jour est toujours épargnée.
  const remoteDays = Number(process.env.BACKUP_R2_KEEP_DAYS ?? 0);
  if (Number.isFinite(remoteDays) && remoteDays > 0) {
    const { ListObjectsV2Command, DeleteObjectsCommand } = await import("@aws-sdk/client-s3");
    const remoteLimit = Date.now() - remoteDays * 86_400_000;
    const stale = [];
    let token;
    do {
      const page = await client.send(new ListObjectsV2Command({ Bucket: process.env.BACKUP_R2_BUCKET, Prefix: `${environment}/taskora-`, ContinuationToken: token }));
      for (const item of page.Contents ?? []) {
        if (item.Key && item.Key !== key && item.LastModified && item.LastModified.getTime() < remoteLimit) stale.push({ Key: item.Key });
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    for (let index = 0; index < stale.length; index += 1000) {
      await client.send(new DeleteObjectsCommand({ Bucket: process.env.BACKUP_R2_BUCKET, Delete: { Objects: stale.slice(index, index + 1000), Quiet: true } }));
    }
    if (stale.length) console.log(`Copies distantes supprimées (plus de ${remoteDays} jours) : ${stale.length}`);
  }
}

const limit = Date.now() - keepDays * 86_400_000;
for (const name of readdirSync(directory)) {
  if (!name.startsWith("taskora-")) continue;
  const path = join(directory, name);
  if (statSync(path).mtimeMs < limit) {
    unlinkSync(path);
    console.log(`Ancienne copie locale supprimée : ${name}`);
  }
}

/**
 * Sauvegarde de la base (CDC 27.2).
 *
 *   npm run db:backup                 sauvegarde dans BACKUP_DIR (par défaut backups/)
 *   npm run db:backup -- --label avant-migration
 *
 * Format personnalisé de pg_dump (compressé, restauration sélective possible),
 * empreinte SHA-256 à côté du fichier, copie vers R2 si BACKUP_R2_BUCKET est
 * défini, et suppression des copies locales plus vieilles que BACKUP_KEEP_DAYS.
 * Le fichier contient des données personnelles : il ne quitte jamais un
 * stockage chiffré et à accès restreint.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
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

const { values } = parseArgs({ options: { label: { type: "string", default: "" } } });
const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL manquante.");
  process.exit(1);
}
const environment = process.env.APP_ENV ?? "development";
const directory = resolve(root, process.env.BACKUP_DIR ?? "backups");
const keepDays = Number(process.env.BACKUP_KEEP_DAYS ?? 14);
mkdirSync(directory, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const label = values.label.replace(/[^\w-]/g, "").slice(0, 40);
const file = join(directory, `taskora-${environment}-${stamp}${label ? `-${label}` : ""}.dump`);

const dump = process.env.PG_DUMP ?? (spawnSync("pg_dump", ["--version"], { stdio: "ignore" }).status === 0 ? "pg_dump" : pgBin("pg_dump"));
console.log(`Sauvegarde vers ${file}`);
const result = spawnSync(dump, ["--format=custom", "--compress=6", "--no-owner", "--no-privileges", `--file=${file}`, url], { stdio: "inherit" });
if (result.status !== 0) {
  console.error("pg_dump a échoué : aucune sauvegarde n'a été produite.");
  process.exit(result.status ?? 1);
}
const content = readFileSync(file);
const digest = createHash("sha256").update(content).digest("hex");
writeFileSync(`${file}.sha256`, `${digest}  ${file.split(/[\\/]/).pop()}\n`);
console.log(`Taille ${(content.length / 1_048_576).toFixed(1)} Mo, SHA-256 ${digest}`);

if (process.env.BACKUP_R2_BUCKET) {
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const client = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "" },
  });
  const key = `${environment}/${file.split(/[\\/]/).pop()}`;
  await client.send(new PutObjectCommand({ Bucket: process.env.BACKUP_R2_BUCKET, Key: key, Body: content, ContentType: "application/octet-stream", Metadata: { sha256: digest } }));
  console.log(`Copie envoyée : r2://${process.env.BACKUP_R2_BUCKET}/${key}`);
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

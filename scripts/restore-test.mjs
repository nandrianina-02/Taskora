/**
 * Test de restauration (CDC 27.2) : une sauvegarde qu'on n'a jamais restaurée
 * n'est qu'un espoir.
 *
 *   npm run db:restore-test                       dernière sauvegarde de BACKUP_DIR
 *   npm run db:restore-test -- --file chemin.dump
 *
 * Restaure dans une base temporaire du même serveur (ou de RESTORE_SERVER_URL),
 * vérifie l'empreinte, les migrations, le nombre de lignes et l'équilibre du
 * registre, puis supprime cette base temporaire, et seulement elle.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { pgBin } from "./pg-local.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
try {
  process.loadEnvFile(join(root, ".env"));
} catch {
  // Variables fournies par l'environnement.
}

const { values } = parseArgs({ options: { file: { type: "string" } } });
const directory = resolve(root, process.env.BACKUP_DIR ?? "backups");
const file =
  values.file ??
  (existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => name.endsWith(".dump"))
        .map((name) => join(directory, name))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
    : undefined);
if (!file || !existsSync(file)) {
  console.error("Aucune sauvegarde trouvée. Lancez d'abord « npm run db:backup ».");
  process.exit(1);
}

const content = readFileSync(file);
if (existsSync(`${file}.sha256`)) {
  const expected = readFileSync(`${file}.sha256`, "utf8").split(/\s+/)[0];
  const actual = createHash("sha256").update(content).digest("hex");
  if (expected !== actual) {
    console.error("L'empreinte ne correspond pas : la sauvegarde est altérée.");
    process.exit(1);
  }
  console.log("Empreinte vérifiée.");
}

// « || » : une variable laissée vide dans .env doit retomber sur la suivante.
const serverUrl = process.env.RESTORE_SERVER_URL || process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!serverUrl) {
  console.error("Aucun serveur où restaurer : indiquez RESTORE_SERVER_URL ou DATABASE_URL.");
  process.exit(1);
}
const server = new URL(serverUrl);
const name = `taskora_restore_${Date.now()}_${randomBytes(3).toString("hex")}`;
const admin = new URL(server);
admin.pathname = "/postgres";
const target = new URL(server);
target.pathname = `/${name}`;

const pg = await import("pg");
const client = new pg.default.Client({ connectionString: admin.toString() });
await client.connect();
await client.query(`CREATE DATABASE "${name}"`);
console.log(`Base temporaire ${name} créée.`);

let failed = false;
try {
  const restore = process.env.PG_RESTORE ?? (spawnSync("pg_restore", ["--version"], { stdio: "ignore" }).status === 0 ? "pg_restore" : pgBin("pg_restore"));
  const result = spawnSync(restore, ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${target}`, file], { stdio: "inherit" });
  if (result.status !== 0) throw new Error("pg_restore a échoué");

  const restored = new pg.default.Client({ connectionString: target.toString() });
  await restored.connect();
  try {
    const migrations = await restored.query(`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`);
    const counts = await restored.query(`SELECT
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM ledger_transactions)::int AS transactions,
      (SELECT count(*) FROM withdrawals)::int AS withdrawals`);
    // Chaque opération doit rester équilibrée : débits = crédits.
    const unbalanced = await restored.query(`SELECT count(*)::int AS n FROM (
      SELECT "transactionId" FROM ledger_entries
      GROUP BY "transactionId"
      HAVING sum(CASE direction WHEN 'DEBIT' THEN "amountMicros" ELSE -"amountMicros" END) <> 0) AS t`);
    console.log(`Migrations appliquées : ${migrations.rows[0].n}`);
    console.log(`Comptes : ${counts.rows[0].users}, opérations : ${counts.rows[0].transactions}, retraits : ${counts.rows[0].withdrawals}`);
    if (unbalanced.rows[0].n > 0) {
      failed = true;
      console.error(`${unbalanced.rows[0].n} opérations déséquilibrées dans la copie restaurée.`);
    } else {
      console.log("Registre équilibré.");
    }
  } finally {
    await restored.end();
  }
} catch (error) {
  failed = true;
  console.error(`Restauration en échec : ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await client.end();
  console.log(`Base temporaire ${name} supprimée.`);
}
console.log(failed ? "Test de restauration : ÉCHEC" : "Test de restauration : réussi");
process.exit(failed ? 1 : 0);

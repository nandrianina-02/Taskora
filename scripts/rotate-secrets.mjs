/**
 * Rotation de la clé de chiffrement (CDC 21.2), en deux temps.
 *
 *   npm run secrets:rotate
 *     Produit une nouvelle clé et la valeur ENCRYPTION_KEYS à déployer : nouvelle
 *     clé en tête, ancienne derrière. Rien n'est modifié.
 *
 *   npm run secrets:rotate -- --reencrypt
 *     Une fois ce trousseau déployé partout, réécrit chaque secret stocké avec la
 *     nouvelle clé. Ensuite seulement, l'ancienne clé peut être retirée.
 *
 * HASH_SECRET ne se fait pas tourner ainsi : il produit des empreintes que l'on
 * compare sans déchiffrer, et le changer les rendrait toutes méconnaissables.
 */
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
try {
  process.loadEnvFile(join(root, ".env"));
} catch {
  // Variables fournies par l'environnement.
}

const current = process.env.ENCRYPTION_KEYS ?? "";
if (!current) {
  console.error("ENCRYPTION_KEYS est vide : lancez d'abord « npm run secrets:generate ».");
  process.exit(1);
}

if (!process.argv.includes("--reencrypt")) {
  const id = `k${new Date().toISOString().slice(0, 10).replaceAll("-", "")}${randomBytes(2).toString("hex")}`;
  const next = `${id}:${randomBytes(32).toString("base64")},${current}`;
  console.log("1. Déployez cette valeur sur l'API et tous les workers :\n");
  console.log(`ENCRYPTION_KEYS=${next}\n`);
  console.log("2. Lancez ensuite, avec ce trousseau : npm run secrets:rotate -- --reencrypt");
  console.log("3. Quand il a terminé, retirez l'ancienne clé de la liste et redéployez.");
  process.exit(0);
}

const { closeContext, createContext, loadConfig, reencryptAll } = await import("@taskora/core");
const ctx = createContext(loadConfig(), "rotation");
try {
  const counts = await reencryptAll(ctx);
  console.log("Secrets réécrits avec la clé courante :");
  for (const [table, count] of Object.entries(counts)) console.log(`  ${table} : ${count}`);
  const keys = current.split(",").length;
  if (keys > 1) console.log(`\nLe trousseau compte ${keys} clés : les anciennes peuvent maintenant être retirées.`);
} finally {
  await closeContext(ctx);
}

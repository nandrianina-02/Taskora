/**
 * Mise en route d'un poste de développement, en une commande : npm run setup
 *
 * 1. vérifie Node ; 2. crée .env avec des secrets neufs s'il manque ;
 * 3. démarre le PostgreSQL du dépôt si DATABASE_URL le désigne ;
 * 4. compile le backend (client Prisma compris), applique les migrations et
 *    charge les données de référence.
 *
 * Rien n'est supprimé : relancer le script est sans danger.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fillTemplate, generateSecrets } from "./generate-secrets.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function step(title, command, args) {
  console.log(`\n> ${title}`);
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) {
    console.error(`\nÉchec : ${title}. Corrigez l'erreur ci-dessus puis relancez « npm run setup ».`);
    process.exit(result.status ?? 1);
  }
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node ${process.versions.node} est trop ancien : il faut au moins 22.13 (voir .nvmrc).`);
  process.exit(1);
}

const envFile = join(root, ".env");
if (!existsSync(envFile)) {
  writeFileSync(envFile, fillTemplate(readFileSync(join(root, ".env.example"), "utf8"), await generateSecrets()));
  console.log("> .env créé, avec des secrets propres à ce poste.");
} else {
  console.log("> .env déjà présent : conservé tel quel.");
}

process.loadEnvFile(envFile);
const database = new URL(process.env.DATABASE_URL ?? "postgresql://127.0.0.1:5544/taskora");
if (["127.0.0.1", "localhost"].includes(database.hostname) && database.port === "5544") {
  step("PostgreSQL du dépôt", process.execPath, ["scripts/pg-local.mjs", "start"]);
}

// La compilation génère d'abord le client Prisma ; le chargement des données en a besoin.
step("Compilation du backend", npm, ["run", "build:backend"]);
step("Migrations", npm, ["run", "db:deploy"]);
step("Données de référence", npm, ["run", "db:seed"]);

console.log(`
Prêt.
  npm run admin:create -- --email vous@exemple.com     premier compte administrateur
  npm run dev                                          API, web et compilation continue
  http://localhost:3000                                site
  http://localhost:4000/api/docs                       documentation de l'API
`);

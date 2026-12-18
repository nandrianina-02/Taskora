/**
 * PostgreSQL de développement, propre à ce dépôt.
 *
 * On ne touche jamais à un serveur déjà installé : ses binaires servent à créer
 * un groupe de bases séparé, dans .local/pg, sur le port 5544. Sans PostgreSQL
 * sur le poste, utiliser plutôt infrastructure/docker/compose.yml.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, ".local", "pg");
export const PORT = Number(process.env.PG_LOCAL_PORT ?? 5544);
const suffix = process.platform === "win32" ? ".exe" : "";

function findBin() {
  const candidates = [];
  if (process.env.PG_BIN) candidates.push(process.env.PG_BIN);
  if (process.platform === "win32") {
    const base = "C:/Program Files/PostgreSQL";
    if (existsSync(base)) for (const version of readdirSync(base).sort((a, b) => Number(b) - Number(a))) candidates.push(join(base, version, "bin"));
  } else {
    for (const version of [18, 17, 16]) candidates.push(`/usr/lib/postgresql/${version}/bin`, `/opt/homebrew/opt/postgresql@${version}/bin`);
    candidates.push("/usr/local/bin", "/usr/bin");
  }
  return candidates.find((dir) => existsSync(join(dir, `initdb${suffix}`)) && existsSync(join(dir, `pg_ctl${suffix}`)));
}

export function pgBin(name) {
  const bin = findBin();
  if (!bin) {
    console.error("PostgreSQL introuvable. Indiquez PG_BIN, ou utilisez infrastructure/docker/compose.dev.yml.");
    process.exit(1);
  }
  return join(bin, `${name}${suffix}`);
}

const running = () => spawnSync(pgBin("pg_ctl"), ["-D", dataDir, "status"], { stdio: "ignore" }).status === 0;

export function start() {
  if (!existsSync(join(dataDir, "PG_VERSION"))) {
    mkdirSync(dataDir, { recursive: true });
    console.log("Création de la base de développement…");
    execFileSync(pgBin("initdb"), ["-D", dataDir, "-U", "taskora", "-A", "trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" });
    // Écoute sur la seule boucle locale : l'accès sans mot de passe y reste confiné.
    writeFileSync(join(dataDir, "postgresql.auto.conf"), `listen_addresses = '127.0.0.1'\nport = ${PORT}\nmax_connections = 80\n`);
  }
  if (!running()) {
    const result = spawnSync(pgBin("pg_ctl"), ["-D", dataDir, "-l", join(root, ".local", "pg.log"), "-w", "start"], { stdio: "ignore" });
    if (result.status !== 0) {
      console.error("PostgreSQL n'a pas démarré. Voir .local/pg.log");
      process.exit(1);
    }
  }
  for (const name of ["taskora", "taskora_test"]) {
    const found = execFileSync(pgBin("psql"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "taskora", "-d", "postgres", "-tAc", `SELECT 1 FROM pg_database WHERE datname = '${name}'`]).toString().trim();
    if (found !== "1") execFileSync(pgBin("createdb"), ["-h", "127.0.0.1", "-p", String(PORT), "-U", "taskora", name]);
  }
  console.log(`PostgreSQL prêt : postgresql://taskora@127.0.0.1:${PORT}/taskora`);
}

export function stop() {
  if (running()) spawnSync(pgBin("pg_ctl"), ["-D", dataDir, "-m", "fast", "stop"], { stdio: "inherit" });
}

const command = process.argv[1] === fileURLToPath(import.meta.url) ? process.argv[2] : null;
if (command === "start") start();
else if (command === "stop") stop();
else if (command) console.error("Usage : node scripts/pg-local.mjs start|stop");

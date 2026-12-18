/**
 * Lance les tests. « unit » ne demande rien ; « integration » exige un
 * PostgreSQL réel, car les garanties financières vivent en partie dans la base.
 *
 * Chaque exécution crée sa propre base, au nom unique, et ne supprime que
 * celle-là : aucune base existante n'est jamais vidée.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { start, PORT } from "./pg-local.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function query(url, sql) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Crée une base éphémère migrée. « server » désigne un serveur, pas une base à réutiliser. */
export async function temporaryDatabase(env) {
  if (!env.TEST_DATABASE_URL) start();
  const server = env.TEST_DATABASE_URL ?? `postgresql://taskora@127.0.0.1:${PORT}/taskora`;
  const name = `taskora_test_${Date.now()}_${randomBytes(3).toString("hex")}`;
  await query(server, `CREATE DATABASE ${name}`);
  const url = new URL(server);
  url.pathname = `/${name}`;
  const result = spawnSync(process.execPath, [join(root, "node_modules/prisma/build/index.js"), "migrate", "deploy", "--config", "packages/database/prisma.config.ts"], {
    cwd: root,
    env: { ...env, DATABASE_URL: url.href, DIRECT_DATABASE_URL: url.href },
    encoding: "utf8",
  });
  const drop = () => query(server, `DROP DATABASE ${name} WITH (FORCE)`);
  if (result.status !== 0) {
    await drop();
    throw new Error(`Migrations refusées :\n${result.stdout}${result.stderr}`);
  }
  return { url: url.href, drop };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const kind = process.argv[2] ?? "unit";
  const only = process.argv[3];
  const env = { ...process.env, APP_ENV: "test", NODE_ENV: "test", LOG_LEVEL: process.env.LOG_LEVEL ?? "silent" };
  const database = kind === "integration" ? await temporaryDatabase(env) : null;
  if (database) env.TEST_DATABASE_URL = database.url;
  const files = readdirSync(join(root, "tests", kind))
    .filter((name) => name.endsWith(".test.ts") && (!only || name.includes(only)))
    .map((name) => join("tests", kind, name));
  const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "--test-reporter=spec", ...files], { cwd: root, stdio: "inherit", env });
  await database?.drop();
  process.exit(result.status ?? 1);
}

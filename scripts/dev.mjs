/**
 * Développement : compilation continue du backend, API relancée à chaque
 * changement, site Next.js. Ctrl+C arrête les trois.
 *
 * Sans REDIS_URL, l'API exécute aussi les tâches programmées : un seul
 * processus suffit pour essayer toute la chaîne de bout en bout.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const windows = process.platform === "win32";
const npx = windows ? "npx.cmd" : "npx";
const npm = windows ? "npm.cmd" : "npm";

if (!existsSync(join(root, ".env"))) {
  console.error("Pas de .env : lancez d'abord « npm run setup ».");
  process.exit(1);
}

// Une première compilation complète, pour que l'API démarre sur du code à jour.
const first = spawnSync(npx, ["tsc", "-b", "tsconfig.json"], { cwd: root, stdio: "inherit", shell: windows });
if (first.status !== 0) process.exit(first.status ?? 1);

const processes = [
  { name: "tsc", color: 90, command: npx, args: ["tsc", "-b", "tsconfig.json", "--watch", "--preserveWatchOutput"] },
  { name: "api", color: 36, command: process.execPath, args: ["--watch-path=apps/api/dist", "--watch-path=packages/core/dist", "--env-file-if-exists=.env", "apps/api/dist/main.js"] },
  { name: "web", color: 35, command: npm, args: ["run", "dev", "-w", "@taskora/web"] },
];

const children = processes.map(({ name, color, command, args }) => {
  const child = spawn(command, args, { cwd: root, shell: windows && command !== process.execPath, env: { ...process.env, FORCE_COLOR: "1" } });
  const prefix = `\x1b[${color}m${name.padEnd(4)}\x1b[0m│ `;
  const relay = (stream, target) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) target.write(`${prefix}${line}\n`);
    });
  };
  relay(child.stdout, process.stdout);
  relay(child.stderr, process.stderr);
  child.on("exit", (code) => console.log(`${prefix}arrêté (${code ?? "signal"})`));
  return child;
});

const stop = () => {
  for (const child of children) if (!child.killed) child.kill();
  setTimeout(() => process.exit(0), 500);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

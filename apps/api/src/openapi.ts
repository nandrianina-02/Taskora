import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { closeContext, createContext, loadConfig } from "@taskora/core";
import { createApp, openApi } from "./app.js";

/**
 * Écrit docs/api/openapi.json sans base ni Redis : la description des routes
 * ne dépend que du code, elle peut donc être produite en intégration continue.
 */
const config = loadConfig({
  APP_ENV: "development",
  DATABASE_URL: "postgresql://openapi@127.0.0.1:1/openapi",
  SESSION_SECRET: "openapi-openapi-openapi-openapi-0000",
  HASH_SECRET: "openapi-openapi-openapi-openapi-0000",
  ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 1).toString("base64")}`,
  LOG_LEVEL: "error",
  LOCAL_STORAGE_DIR: ".local/openapi",
} as NodeJS.ProcessEnv);
const ctx = createContext(config, "openapi");
const app = await createApp(ctx);
const target = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/api/openapi.json");
mkdirSync(dirname(target), { recursive: true });
const document = openApi(app);
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
console.log(`${Object.keys(document.paths).length} chemins décrits dans ${target}`);
await app.close();
await closeContext(ctx);

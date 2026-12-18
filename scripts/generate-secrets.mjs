/**
 * Produit un jeu de secrets neuf.
 *
 *   npm run secrets:generate            affiche les valeurs
 *   npm run secrets:generate -- --write crée .env depuis .env.example, sans jamais écraser un .env existant
 *
 * Un jeu par environnement : partager des secrets entre préproduction et
 * production ferait d'une fuite de l'une une fuite de l'autre (CDC 21.2).
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export async function generateSecrets() {
  const keyId = `k${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;
  const values = {
    HASH_SECRET: randomBytes(48).toString("base64url"),
    ENCRYPTION_KEYS: `${keyId}:${randomBytes(32).toString("base64")}`,
    INTERNAL_TOKEN: randomBytes(32).toString("base64url"),
  };
  try {
    const { generateVAPIDKeys } = await import("web-push");
    const vapid = generateVAPIDKeys();
    values.VAPID_PUBLIC_KEY = vapid.publicKey;
    values.VAPID_PRIVATE_KEY = vapid.privateKey;
  } catch {
    // web-push absent : les notifications push resteront simplement désactivées.
  }
  return values;
}

/** Remplit les lignes vides du modèle ; les valeurs déjà présentes sont gardées. */
export function fillTemplate(template, values) {
  return template
    .split(/\r?\n/)
    .map((line) => {
      const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
      if (!match || match[2] !== "" || !(match[1] in values)) return line;
      return `${match[1]}=${values[match[1]]}`;
    })
    .join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const values = await generateSecrets();
  if (process.argv.includes("--write")) {
    const target = join(root, ".env");
    if (existsSync(target)) {
      console.error(".env existe déjà : rien n'a été modifié. Supprimez-le d'abord si vous voulez vraiment le recréer.");
      process.exit(1);
    }
    writeFileSync(target, fillTemplate(readFileSync(join(root, ".env.example"), "utf8"), values));
    console.log(".env créé avec des secrets neufs.");
  } else {
    for (const [key, value] of Object.entries(values)) console.log(`${key}=${value}`);
  }
}

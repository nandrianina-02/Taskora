#!/usr/bin/env node
/**
 * Parité des textes français et anglais (CDC 17) : chaque clé existe dans les
 * deux langues, avec les mêmes variables ICU. Exception voulue : « errors.* ».
 * En français, l'interface affiche tel quel le message de l'API, déjà rédigé
 * en français ; l'anglais traduit chaque code d'erreur du domaine.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../apps/web/messages");
const LOCALES = ["fr", "en"];
const ASYMMETRIC = [/^errors\./, /^admin\.errors\./];
// Emojis : interdits dans les textes comme dans le code.
// Le sélecteur de variante FE0F se combine au caractère qui le précède : hors de
// la classe, sinon la classe teste un caractère composé.
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]|\u{FE0F}/u;

function flatten(node, prefix = "", out = new Map()) {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") flatten(value, path, out);
    else out.set(path, String(value));
  }
  return out;
}

/** Variables d'un message ICU : {name}, {count, plural, ...} ; le # des pluriels n'en est pas une. */
function variables(message) {
  const found = new Set();
  let depth = 0;
  let start = -1;
  for (let index = 0; index < message.length; index += 1) {
    const char = message[index];
    if (char === "{") {
      if (depth === 0) start = index + 1;
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        const name = message.slice(start, index).split(",")[0].trim();
        if (/^[A-Za-z_][\w]*$/.test(name)) found.add(name);
        start = -1;
      }
    }
  }
  return [...found].sort().join(",");
}

const files = new Set(LOCALES.flatMap((locale) => readdirSync(join(root, locale)).filter((name) => name.endsWith(".json"))));
const problems = [];
let total = 0;

for (const file of [...files].sort()) {
  const maps = {};
  for (const locale of LOCALES) {
    try {
      maps[locale] = flatten(JSON.parse(readFileSync(join(root, locale, file), "utf8")));
    } catch (error) {
      problems.push(`${locale}/${file} : illisible (${error instanceof Error ? error.message : String(error)})`);
      maps[locale] = new Map();
    }
  }
  const [first, second] = LOCALES.map((locale) => maps[locale]);
  total += first.size;
  for (const [a, b, from, to] of [
    [first, second, LOCALES[0], LOCALES[1]],
    [second, first, LOCALES[1], LOCALES[0]],
  ]) {
    for (const key of a.keys()) {
      if (ASYMMETRIC.some((pattern) => pattern.test(key))) continue;
      if (!b.has(key)) problems.push(`${file} : « ${key} » existe en ${from}, absent en ${to}`);
    }
  }
  for (const [key, value] of first) {
    const other = second.get(key);
    if (other !== undefined && variables(value) !== variables(other)) problems.push(`${file} : « ${key} » n'a pas les mêmes variables (${variables(value) || "aucune"} / ${variables(other) || "aucune"})`);
  }
  for (const locale of LOCALES) {
    for (const [key, value] of maps[locale]) {
      if (!value.trim()) problems.push(`${locale}/${file} : « ${key} » est vide`);
      if (EMOJI.test(value)) problems.push(`${locale}/${file} : « ${key} » contient un emoji`);
    }
  }
}

if (problems.length) {
  console.error(`${problems.length} problème(s) dans les textes :`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Textes cohérents : ${files.size} fichiers, ${total} clés par langue.`);

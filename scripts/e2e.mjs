#!/usr/bin/env node
/**
 * Parcours de bout en bout dans un vrai navigateur (CDC 26) : inscription,
 * vérification de l'adresse, connexion, tableau de bord, missions,
 * portefeuille, retraits, assistance, préférences, double authentification,
 * déconnexion puis reconnexion avec le code.
 *
 * Prérequis : le site (WEB_URL) et l'API tournent, sans SMTP_URL : l'API écrit
 * alors les e-mails dans son journal, où le script lit le lien de vérification.
 *
 *   E2E_API_LOG=chemin/du/journal/api.log node scripts/e2e.mjs
 *
 * Variables : E2E_WEB_URL (http://localhost:3000), E2E_CHROME (chemin de
 * Chrome ou Edge), E2E_OUT (.local/e2e, captures d'écran), E2E_HEADED=1.
 * Le compte créé porte une adresse en @example.test : il ne reçoit rien.
 */
import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve(import.meta.dirname, "..");
const WEB = (process.env.E2E_WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
const LOG = process.env.E2E_API_LOG;
const OUT = resolve(root, process.env.E2E_OUT ?? ".local/e2e");
const CHROME =
  process.env.E2E_CHROME ??
  [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find((path) => existsSync(path));

if (!LOG) fail("E2E_API_LOG manquant : indiquez le fichier où l'API écrit son journal.");
if (!CHROME) fail("Navigateur introuvable : indiquez son chemin dans E2E_CHROME.");
mkdirSync(OUT, { recursive: true });

function fail(message) {
  console.error(`e2e : ${message}`);
  process.exit(2);
}

// Libellés tirés des fichiers de textes : le script suit les formulations du site.
const messages = Object.assign({}, ...["common", "auth", "member"].map((name) => JSON.parse(readFileSync(join(root, "apps/web/messages/fr", `${name}.json`), "utf8"))));
const text = (path) => path.split(".").reduce((node, key) => node?.[key], messages) ?? fail(`texte absent : ${path}`);

/** Code TOTP à six chiffres (RFC 6238), pour activer puis utiliser la double authentification. */
function totp(secret, at = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  const offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function verificationLink(email, since) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const lines = readFileSync(LOG, "utf8").split(/\r?\n/).filter((line) => line.includes(email) && line.includes("verify-email?token="));
    for (const line of lines.reverse()) {
      try {
        const entry = JSON.parse(line);
        if (entry.time && Date.parse(entry.time) < since) continue;
        const token = /verify-email\?token=([A-Za-z0-9_-]+)/.exec(entry.msg ?? "")?.[1];
        if (token) return `${WEB}/fr/verify-email?token=${token}`;
      } catch {
        // Ligne non JSON (trace de démarrage) : ignorée.
      }
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`aucun lien de vérification pour ${email} dans ${LOG}`);
}

const results = [];
const problems = [];
let shot = 0;

async function step(name, task) {
  const started = Date.now();
  try {
    await task();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  ok   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error instanceof Error ? error.message.split("\n")[0] : String(error) });
    console.log(`  ÉCHEC ${name} : ${results.at(-1).error}`);
  }
}

const browser = await chromium.launch({ executablePath: CHROME, headless: process.env.E2E_HEADED !== "1" });
const context = await browser.newContext({ locale: "fr-FR", viewport: { width: 1360, height: 900 } });
const page = await context.newPage();
// En développement, Next compile chaque page à sa première visite : la navigation peut être longue.
page.setDefaultTimeout(20_000);
page.setDefaultNavigationTimeout(120_000);
page.on("pageerror", (error) => problems.push(`erreur de page : ${error.message}`));
page.on("console", (message) => {
  if (message.type() === "error" && !/favicon|Failed to load resource: the server responded with a status of 4\d\d/.test(message.text())) problems.push(`console : ${message.text().slice(0, 200)}`);
});
page.on("response", (response) => {
  if (response.status() >= 500) problems.push(`HTTP ${response.status()} ${response.url()}`);
});

async function visit(path, check) {
  await page.goto(`${WEB}${path}`, { waitUntil: "networkidle" });
  if (await page.getByText(text("states.errorTitle")).count()) throw new Error(`écran d'erreur sur ${path}`);
  if (check) await check();
  shot += 1;
  await page.screenshot({ path: join(OUT, `${String(shot).padStart(2, "0")}-${path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "accueil"}.png`), fullPage: true });
}

const stamp = Date.now().toString(36);
const email = `e2e-${stamp}@example.test`;
const password = `Parcours-${stamp}-Taskora!`;
let secret = "";
const since = Date.now() - 1000;

console.log(`Parcours de bout en bout sur ${WEB} avec ${email}`);

await step("inscription", async () => {
  await page.goto(`${WEB}/fr/signup`, { waitUntil: "networkidle" });
  await page.locator('input[name="firstName"]').fill("Hery");
  await page.locator('input[name="lastName"]').fill("Rabe");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  const country = page.locator('select[name="country"]');
  const values = await country.locator("option").evaluateAll((options) => options.map((option) => option.value).filter(Boolean));
  await country.selectOption(values.includes("MG") ? "MG" : values[0]);
  await page.locator('input[name="birthDate"]').fill("1994-05-12");
  await page.locator('input[name="acceptTerms"]').check();
  await page.locator('input[name="acceptPrivacy"]').check();
  await page.locator('button[type="submit"]').click();
  await page.getByText(text("auth.signup.sentTitle")).waitFor();
});

await step("vérification de l'adresse", async () => {
  await page.goto(await verificationLink(email, since), { waitUntil: "networkidle" });
  await page.getByRole("button", { name: text("auth.verify.confirm") }).click();
  await page.waitForURL(/\/fr\/app/, { timeout: 20_000 });
});

await step("tableau de bord", () =>
  visit("/fr/app", async () => {
    await page.getByRole("heading", { level: 1 }).waitFor();
    await page.getByRole("button", { name: text("member.dashboard.chart.ranges.7d") }).click();
    await page.waitForURL(/range=7d/);
  }),
);
await step("missions", () => visit("/fr/app/missions", () => page.getByRole("heading", { name: text("member.missions.title") }).waitFor()));
await step("missions personnalisées", () => visit("/fr/app/missions?tab=personal"));
await step("historique", () => visit("/fr/app/history"));
await step("portefeuille", () => visit("/fr/app/wallet", () => page.getByRole("link", { name: text("member.wallet.export") }).waitFor()));
await step("retraits", () => visit("/fr/app/withdrawals"));
await step("demande de retrait sans moyen", () => visit("/fr/app/withdrawals/new", () => page.getByText(text("member.withdrawals.request.noMethod")).waitFor()));
await step("moyens de retrait", () => visit("/fr/app/withdrawals/methods"));
await step("parrainage", () => visit("/fr/app/referral", () => page.locator("#referral-link").waitFor()));
await step("notifications", () => visit("/fr/app/notifications"));
await step("contestations", () => visit("/fr/app/disputes"));

await step("demande d'assistance : création, réponse, clôture", async () => {
  await visit("/fr/app/support/new");
  await page.locator('input[name="subject"]').fill("Question sur un retrait");
  await page.locator('textarea[name="message"]').fill("Je voudrais savoir quel délai prévoir pour un premier retrait vers MVola.");
  await page.getByRole("button", { name: text("member.support.form.submit") }).click();
  await page.waitForURL(/\/fr\/app\/support\/[0-9a-f-]{36}$/);
  await page.locator("#reply").fill("Précision : mon compte est récent.");
  await page.getByRole("button", { name: text("member.support.thread.send") }).click();
  await page.getByText("Précision : mon compte est récent.").waitFor();
  await page.getByRole("button", { name: text("member.support.thread.close") }).click();
  await page.getByRole("dialog").getByRole("button", { name: text("member.support.thread.close") }).click();
  await page.getByText(text("member.support.thread.closed")).waitFor();
});

await step("préférences de notification", async () => {
  await visit("/fr/app/settings/notifications");
  await page.getByRole("switch").nth(1).click();
  await page.getByRole("button", { name: text("member.settings.notifications.save") }).click();
  await page.getByText(text("common.saved")).waitFor();
});

await step("profil et vérifications", async () => {
  await visit("/fr/app/settings");
  await visit("/fr/app/settings/verification");
  await visit("/fr/app/settings/privacy");
});

await step("double authentification : activation", async () => {
  await visit("/fr/app/settings/security");
  await page.getByRole("button", { name: text("member.settings.security.mfa.enable") }).click();
  secret = (await page.locator("p.font-mono.break-all").first().textContent())?.trim() ?? "";
  if (!/^[A-Z2-7]+=*$/.test(secret)) throw new Error("clé de double authentification illisible");
  // L'activation exige la preuve actuelle : ici, le mot de passe.
  // Le formulaire de changement de mot de passe porte le même libellé : on vise celui de l'activation.
  await page.locator("form").filter({ has: page.locator('input[name="code"]') }).getByLabel(text("member.reauth.password"), { exact: true }).fill(password);
  await page.locator('input[name="code"]').fill(totp(secret));
  await page.getByRole("button", { name: text("member.settings.security.mfa.confirm") }).click();
  await page.getByText(text("member.settings.security.mfa.codesTitle")).waitFor();
  await page.getByRole("button", { name: text("member.settings.security.mfa.doneCodes") }).click();
});

await step("déconnexion puis reconnexion avec le code", async () => {
  await page.getByRole("button", { name: text("common.account") }).click();
  await page.getByRole("menuitem", { name: text("member.shell.logout") }).click();
  await page.waitForURL(/\/fr\/login/);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.locator('input[name="code"]').waitFor();
  // Le code de l'activation ne peut pas resservir (anti-rejeu) : celui de la période suivante est admis par la tolérance d'une période.
  await page.locator('input[name="code"]').fill(totp(secret, Date.now() + 30_000));
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/\/fr\/app/, { timeout: 20_000 });
});

await step("espace membre en anglais", () => visit("/en/app/wallet"));
await step("affichage mobile", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await visit("/fr/app");
});

await browser.close();

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} étapes réussies. Captures : ${OUT}`);
if (problems.length) {
  console.log(`\nProblèmes relevés pendant le parcours (${problems.length}) :`);
  for (const problem of [...new Set(problems)].slice(0, 30)) console.log(`  - ${problem}`);
}
process.exit(failed.length || problems.length ? 1 : 0);

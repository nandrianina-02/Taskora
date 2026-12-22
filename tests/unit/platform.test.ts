import assert from "node:assert/strict";
import { test } from "node:test";
import { createCipher, hashPassword, ipAllowed, loadConfig, messages, period, toCsv, totpCode, verifyPassword, verifyTotp, inspectFile } from "@taskora/core";
import { DEFAULT_ROLES, SENSITIVE_PERMISSIONS } from "@taskora/shared";
import { partnerSchema, passwordSchema, registerSchema, withdrawalRequestSchema, usdAmount } from "@taskora/validation";
import { TEST_ENV } from "../support/context.ts";

test("mot de passe : empreinte salée et vérification", async () => {
  const [first, second] = await Promise.all([hashPassword("correct horse battery"), hashPassword("correct horse battery")]);
  assert.notEqual(first, second);
  assert.equal((await verifyPassword("correct horse battery", first)).valid, true);
  assert.equal((await verifyPassword("correct horse batterie", first)).valid, false);
});

test("TOTP : vecteurs de la RFC 6238", () => {
  // Secret ASCII « 12345678901234567890 », six derniers chiffres des valeurs publiées.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(totpCode(secret, Math.floor(59 / 30)), "287082");
  assert.equal(totpCode(secret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(totpCode(secret, Math.floor(2000000000 / 30)), "279037");
  assert.equal(verifyTotp(secret, "287082", 59_000), 1);
  assert.equal(verifyTotp(secret, "287082", 400_000), null);
});

test("chiffrement : rotation de clé et altération", () => {
  const old = `a:${Buffer.alloc(32, 1).toString("base64")}`;
  const fresh = `b:${Buffer.alloc(32, 2).toString("base64")}`;
  const sealed = createCipher(old, "h".repeat(32)).encrypt("+261341234567");
  assert.ok(!sealed.includes("341234567"));
  assert.equal(createCipher(`${fresh},${old}`, "h".repeat(32)).decrypt(sealed), "+261341234567");
  assert.throws(() => createCipher(fresh, "h".repeat(32)).decrypt(sealed));
  assert.throws(() => createCipher(old, "h".repeat(32)).decrypt(`${sealed.slice(0, -4)}AAAA`));
});

test("la production refuse une configuration incomplète", () => {
  assert.throws(() => loadConfig({ ...TEST_ENV, APP_ENV: "production" }), (error: Error) => /REDIS_URL/.test(error.message) && /HTTPS/.test(error.message) && /TURNSTILE/.test(error.message));
  assert.equal(loadConfig(TEST_ENV).sandbox, true);
});

test("la sauvegarde par les workers exige un bucket, et reste éteinte par défaut", () => {
  assert.throws(() => loadConfig({ ...TEST_ENV, BACKUP_IN_WORKERS: "true" }), /BACKUP_R2_BUCKET/);
  assert.equal(loadConfig({ ...TEST_ENV, BACKUP_IN_WORKERS: "true", BACKUP_R2_BUCKET: "sauvegardes" }).BACKUP_IN_WORKERS, true);
  const defaults = loadConfig(TEST_ENV);
  assert.equal(defaults.BACKUP_IN_WORKERS, false);
  assert.equal(defaults.BACKUP_R2_KEEP_DAYS, 14);
});

test("le support ne touche ni aux soldes ni aux paiements", () => {
  const support = new Set<string>(DEFAULT_ROLES.SUPPORT.permissions);
  for (const permission of SENSITIVE_PERMISSIONS) assert.equal(support.has(permission), false, permission);
  assert.equal(DEFAULT_ROLES.USER.permissions.length, 0);
  assert.equal(DEFAULT_ROLES.FINANCE.permissions.includes("adjustments.approve"), false, "celui qui propose un ajustement ne l'approuve pas");
});

test("validation des saisies", () => {
  const base = { firstName: "Soa", lastName: "R", email: "  Soa@Exemple.MG ", password: "une phrase assez longue", country: "mg", locale: "fr", birthDate: "1999-01-01", acceptTerms: true, acceptPrivacy: true };
  assert.equal(registerSchema.parse(base).email, "soa@exemple.mg");
  assert.equal(registerSchema.safeParse({ ...base, acceptTerms: false }).success, false);
  assert.equal(registerSchema.safeParse({ ...base, birthDate: "1999-02-31" }).success, false);
  assert.equal(passwordSchema.safeParse("aaaaaaaaaaaaaaa").success, false);
  assert.equal(passwordSchema.safeParse("motdepasse1234").success, false);
  assert.equal(usdAmount.parse("12,5"), "12.5");
  for (const bad of ["-1", "1e5", "0x10", "", "1.1234567", "NaN"]) assert.equal(withdrawalRequestSchema.safeParse({ methodId: "00000000-0000-7000-8000-000000000000", amount: bad, clientKey: "12345678" }).success, false, bad);
});

test("périodes : le jour commence à minuit chez le membre", () => {
  const now = new Date("2026-12-17T22:30:00Z");
  const local = period.resolvePeriod({ range: "today" }, now, "Indian/Antananarivo");
  assert.equal(local.from.toISOString(), "2026-12-17T21:00:00.000Z");
  assert.deepEqual(local.buckets, ["2026-12-18"]);
  const week = period.resolvePeriod({ range: "7d" }, now, "UTC");
  assert.equal(week.buckets.length, 7);
  assert.equal(week.to.getTime() - week.from.getTime(), 7 * 86_400_000);
  assert.equal(period.resolvePeriod({ range: "365d" }, now, "UTC").step, "month");
  assert.equal(period.resolvePeriod({ range: "30d" }, now, "Pas/Un_Fuseau").zone, "UTC");
});

test("un titre piégé ne devient pas une formule de tableur", () => {
  const csv = toCsv(["a"], [["=HYPERLINK(\"http://x\")"], ["-12.50"], ["+33"], ["simple, avec virgule"]]);
  assert.match(csv, /"'=HYPERLINK/);
  assert.match(csv, /\r\n-12\.50\r\n/);
  assert.match(csv, /"simple, avec virgule"/);
});

test("un fichier est jugé sur son contenu, pas sur son nom", () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
  assert.equal(inspectFile("avatar", png), "image/png");
  assert.throws(() => inspectFile("avatar", Buffer.from("<svg onload=alert(1)>")), /Format/);
  assert.throws(() => inspectFile("avatar", Buffer.from("%PDF-1.7")), /Format/);
  assert.throws(() => inspectFile("avatar", Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)])), /volumineux/);
});

test("adresses des partenaires : adresses isolées et plages CIDR", () => {
  const list = ["203.0.113.0/24", "198.51.100.7", "2001:db8::/32"];
  assert.equal(ipAllowed([], undefined), true, "une liste vide laisse la signature décider");
  assert.equal(ipAllowed(list, undefined), false);
  assert.equal(ipAllowed(list, "203.0.113.42"), true);
  assert.equal(ipAllowed(list, "203.0.114.1"), false);
  assert.equal(ipAllowed(list, "198.51.100.7"), true);
  assert.equal(ipAllowed(list, "198.51.100.8"), false);
  assert.equal(ipAllowed(list, "::ffff:203.0.113.9"), true, "forme IPv6 d'une adresse IPv4");
  assert.equal(ipAllowed(list, "2001:db8:1::5"), true);
  assert.equal(ipAllowed(list, "pas-une-adresse"), false);
  assert.equal(ipAllowed(["10.0.0.0/99", "10.0.0.1"], "10.0.0.1"), true, "une entrée invalide est ignorée");
  const base = { slug: "essai", adapter: "sandbox", name: "Essai" };
  assert.equal(partnerSchema.safeParse({ ...base, allowedIps: [" 203.0.113.0/24 ", "2001:db8::1"] }).success, true);
  const refused = partnerSchema.safeParse({ ...base, allowedIps: ["203.0.113.0/33"] });
  assert.equal(refused.success, false);
  assert.equal(refused.error?.issues[0]?.message, "ipAddress");
});

test("Brevo et Gmail : expéditeur lu dans MAIL_FROM, réponse vers le support", async () => {
  assert.deepEqual(messages.parseAddress("Taskora <envoi@exemple.mg>"), { name: "Taskora", email: "envoi@exemple.mg" });
  assert.deepEqual(messages.parseAddress("\"Taskora, préproduction\" <envoi@exemple.mg>"), { name: "Taskora, préproduction", email: "envoi@exemple.mg" });
  assert.deepEqual(messages.parseAddress("envoi@exemple.mg"), { email: "envoi@exemple.mg" });
  const mail = { to: "membre@exemple.mg", subject: "Objet", html: "<p>Corps</p>", text: "Corps" };
  assert.deepEqual(messages.brevoPayload({ MAIL_FROM: "Taskora <envoi@exemple.mg>", SUPPORT_EMAIL: "aide@exemple.mg" }, mail), {
    sender: { name: "Taskora", email: "envoi@exemple.mg" },
    to: [{ email: "membre@exemple.mg" }],
    replyTo: { email: "aide@exemple.mg" },
    subject: "Objet",
    htmlContent: "<p>Corps</p>",
    textContent: "Corps",
  });
  assert.equal("replyTo" in messages.brevoPayload({ MAIL_FROM: "envoi@exemple.mg", SUPPORT_EMAIL: undefined }, mail), false);
  // La préproduction accepte Brevo seul, sans serveur SMTP.
  assert.throws(() => loadConfig({ ...TEST_ENV, APP_ENV: "staging" }), /SMTP_URL, BREVO_API_KEY ou GMAIL_REFRESH_TOKEN/);
  // Les trois réglages Gmail vont ensemble : un jeton sans son client ne servirait à rien.
  assert.throws(() => loadConfig({ ...TEST_ENV, GMAIL_REFRESH_TOKEN: "jeton" }), /vont ensemble/);
  const raw = Buffer.from(await messages.gmailRaw({ MAIL_FROM: "Taskora <envoi@exemple.mg>", SUPPORT_EMAIL: "aide@exemple.mg" }, mail), "base64url").toString("utf8");
  assert.match(raw, /^From: Taskora <envoi@exemple\.mg>\r$/m);
  assert.match(raw, /^To: membre@exemple\.mg\r$/m);
  assert.match(raw, /^Reply-To: aide@exemple\.mg\r$/m);
  assert.match(raw, /^Subject: Objet\r$/m);
  assert.match(raw, /<p>Corps<\/p>/);
});

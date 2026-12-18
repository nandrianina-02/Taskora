import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { credentials, messages, system } from "@taskora/core";
import { createApp } from "../../apps/api/dist/app.js";
import { createSandboxPartner, createStaff, quiet, signedUrl, superActor, testContext, type TestContext } from "../support/context.ts";

let ctx: TestContext;
let app: Awaited<ReturnType<typeof createApp>>;
let base: string;

before(async () => {
  ctx = await testContext();
  await createSandboxPartner(ctx);
  app = await createApp(ctx);
  await app.listen(0, "127.0.0.1");
  base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});
after(async () => {
  await app.close();
  await quiet(ctx);
});

interface Call {
  method?: string;
  body?: unknown;
  cookie?: string;
  csrf?: boolean;
  headers?: Record<string, string>;
}

async function call(path: string, options: Call = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.csrf !== false && options.method && options.method !== "GET") headers["x-taskora-csrf"] = "1";
  if (options.cookie) headers.cookie = options.cookie;
  const response = await fetch(`${base}${path}`, { method: options.method ?? "GET", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), redirect: "manual" });
  const text = await response.text();
  let json: Record<string, unknown> | null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { status: response.status, json, text, headers: response.headers };
}

const errorCode = (json: Record<string, unknown> | null) => (json?.error as { code?: string } | undefined)?.code;
const sessionCookie = (headers: Headers) => headers.getSetCookie().find((item) => item.startsWith("taskora_session="))?.split(";")[0] ?? "";

async function signUp(): Promise<{ email: string; cookie: string; id: string }> {
  const email = `api-${randomUUID().slice(0, 8)}@exemple.mg`;
  const created = await call("/api/v1/auth/register", { method: "POST", body: { firstName: "Lova", lastName: "Rabe", email, password: "un-mot-de-passe-long", country: "MG", locale: "fr", birthDate: "1994-06-02", acceptTerms: true, acceptPrivacy: true } });
  assert.equal(created.status, 202);
  await ctx.queue.idle();
  const token = /token=([\w-]+)/.exec(messages.outbox.findLast((item) => item.to === email)?.text ?? "")?.[1];
  const verified = await call("/api/v1/auth/verify-email", { method: "POST", body: { token } });
  assert.equal(verified.status, 200);
  assert.equal(verified.json?.status, "signed_in");
  // Le navigateur ne voit jamais le jeton : il n'est que dans le cookie httpOnly.
  assert.equal(verified.json?.token, undefined);
  const cookie = sessionCookie(verified.headers);
  assert.match(verified.headers.getSetCookie().join(";"), /HttpOnly/i);
  const user = await ctx.db.user.findUniqueOrThrow({ where: { email } });
  return { email, cookie, id: user.id };
}

test("une écriture sans en-tête anti-CSRF ou depuis une origine inconnue est refusée", async () => {
  const bare = await call("/api/v1/auth/login", { method: "POST", body: { email: "x@exemple.mg", password: "abc" }, csrf: false });
  assert.equal(bare.status, 403);
  assert.equal(errorCode(bare.json), "CSRF");
  const foreign = await call("/api/v1/auth/login", { method: "POST", body: { email: "x@exemple.mg", password: "abc" }, headers: { origin: "https://pirate.example" } });
  assert.equal(foreign.status, 403);
});

test("inscription, confirmation, puis accès à son seul espace", async () => {
  const member = await signUp();
  const me = await call("/api/v1/users/me", { cookie: member.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.json?.email, member.email);
  const wallet = await call("/api/v1/wallet", { cookie: member.cookie });
  assert.equal(wallet.status, 200);
  // Les montants sortent en chaîne de micro-dollars.
  assert.match(wallet.text, /"availableMicros":"0"/);
  assert.equal((await call("/api/v1/wallet")).status, 401);
});

test("un membre n'atteint aucune route de l'administration", async () => {
  const member = await signUp();
  const denied = await call("/api/v1/admin/users", { cookie: member.cookie });
  assert.equal(denied.status, 403);
  assert.equal(errorCode(denied.json), "FORBIDDEN");
  const settings = await call("/api/v1/admin/settings", { method: "PATCH", cookie: member.cookie, body: { values: { "rewards.userBps": 9000 }, reason: "Je me sers" } });
  assert.equal(settings.status, 403);
});

test("l'équipe atteint l'administration, et chaque consultation est journalisée", async () => {
  const staff = await createStaff(ctx);
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: staff.id } });
  const login = await call("/api/v1/auth/login", { method: "POST", body: { email: user.email, password: "un-mot-de-passe-long" } });
  const cookie = sessionCookie(login.headers);
  const list = await call("/api/v1/admin/users?perPage=5", { cookie });
  assert.equal(list.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(await ctx.db.adminLog.count({ where: { actorId: staff.id, path: { startsWith: "/api/v1/admin/users" } } }));
});

test("une entrée invalide est refusée avant la base, avec le détail des champs", async () => {
  const response = await call("/api/v1/auth/register", { method: "POST", body: { email: "pas-une-adresse", password: "court" } });
  assert.equal(response.status, 422);
  assert.equal(errorCode(response.json), "VALIDATION");
  const issues = ((response.json?.error as { details?: { issues?: Array<{ path: string }> } }).details?.issues ?? []).map((issue) => issue.path);
  assert.ok(issues.includes("email"));
  assert.ok(issues.includes("password"));
  const badId = await call("/api/v1/wallet/transactions/pas-un-uuid", { cookie: (await signUp()).cookie });
  assert.equal(badId.status, 422);
});

test("l'application mobile reçoit son jeton et l'utilise sans cookie", async () => {
  const member = await signUp();
  const login = await call("/api/v1/auth/login", { method: "POST", body: { email: member.email, password: "un-mot-de-passe-long" }, headers: { "x-taskora-client": "app" } });
  const token = typeof login.json?.token === "string" ? login.json.token : "";
  assert.ok(token.length > 20);
  // Pas de cookie, donc pas de CSRF possible : l'en-tête n'est pas exigé.
  const ticket = await call("/api/v1/support/tickets", { method: "POST", csrf: false, headers: { authorization: `Bearer ${token}` }, body: { category: "TECHNICAL", subject: "Écran blanc", message: "L'application reste sur un écran blanc au démarrage." } });
  assert.equal(ticket.status, 201);
  const logout = await call("/api/v1/auth/logout", { method: "POST", csrf: false, headers: { authorization: `Bearer ${token}` } });
  assert.equal(logout.status, 204);
  assert.equal((await call("/api/v1/users/me", { headers: { authorization: `Bearer ${token}` } })).status, 401);
});

test("une notification de partenaire passe par HTTP avec l'adresse exacte, une fausse est refusée", async () => {
  const member = await signUp();
  const partner = await ctx.db.partner.findUniqueOrThrow({ where: { slug: "bac-a-sable" } });
  const offer = await ctx.db.offer.findFirstOrThrow({ where: { partnerId: partner.id, externalId: "enquete-1" } });
  const started = await call(`/api/v1/offers/${offer.id}/start`, { method: "POST", cookie: member.cookie });
  assert.equal(started.status, 200);
  const clickId = String(started.json?.clickId);
  await ctx.db.offerClick.update({ where: { id: clickId }, data: { createdAt: new Date(Date.now() - 3_600_000) } });

  const params = { tx: randomUUID(), user: await credentials.partnerUserRef(ctx, partner.id, member.id), click: clickId, offer: "enquete-1", usd: "1" };
  const url = new URL(signedUrl(ctx, params));
  const accepted = await fetch(`${base}${url.pathname}${url.search}`);
  assert.equal(accepted.status, 200);
  await ctx.queue.idle();
  assert.equal(await ctx.db.conversion.count({ where: { externalId: params.tx } }), 1);

  // Montant falsifié : la signature ne correspond plus.
  await fetch(`${base}${url.pathname}${url.search.replace("usd=1", "usd=900")}`);
  await ctx.queue.idle();
  assert.equal(await ctx.db.conversion.count({ where: { externalId: params.tx } }), 1);
  assert.equal(await ctx.db.webhookEvent.count({ where: { partnerId: partner.id, status: "REJECTED" } }) >= 1, true);
});

test("en maintenance, les membres attendent, mais les partenaires et la santé répondent", async () => {
  const member = await signUp();
  await system.updateSettings(ctx, { values: { "platform.maintenance": true }, reason: "Maintenance de test" }, superActor((await createStaff(ctx)).id));
  try {
    const blocked = await call("/api/v1/wallet", { cookie: member.cookie });
    assert.equal(blocked.status, 503);
    assert.equal(errorCode(blocked.json), "MAINTENANCE");
    assert.equal((await call("/health")).status, 200);
    assert.equal((await call("/api/v1/public/status")).status, 200);
    const webhook = await fetch(`${base}/api/v1/webhooks/bac-a-sable?tx=1&sig=0`);
    assert.notEqual(webhook.status, 503);
  } finally {
    await system.updateSettings(ctx, { values: { "platform.maintenance": false }, reason: "Fin de maintenance" }, superActor((await createStaff(ctx)).id));
  }
});

test("pages publiques, documentation, métriques et erreurs au même format", async () => {
  const settings = await call("/api/v1/public/settings");
  assert.equal(settings.status, 200);
  assert.equal((settings.json?.values as Record<string, unknown>)["rewards.userBps"] !== undefined, true);
  // Les réglages internes ne sortent jamais.
  assert.equal((settings.json?.values as Record<string, unknown>)["withdrawals.dualApprovalAbove"], undefined);
  const terms = await call("/api/v1/public/pages/terms", { headers: { "x-taskora-locale": "en" } });
  assert.equal(terms.status, 200);
  assert.equal(terms.json?.locale, "en");
  const docs = await call("/api/docs.json");
  assert.equal(docs.status, 200);
  assert.ok(Object.keys((docs.json?.paths as object) ?? {}).length > 100);
  const metrics = await call("/metrics");
  assert.equal(metrics.status, 200);
  assert.match(metrics.text, /taskora_http_requests_total/);
  const missing = await call("/api/v1/nulle-part");
  assert.equal(missing.status, 404);
  assert.equal(errorCode(missing.json), "NOT_FOUND");
  assert.ok((missing.json?.error as { requestId?: string }).requestId);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { createAdapterRegistry, hmac, sha256, type AdapterContext, type PostbackRequest } from "@taskora/partner-engine";
import { createAirtel, createPayPal, createProviderRegistry, manualProvider } from "@taskora/payment-engine";
import { HttpError, type HttpClient } from "@taskora/shared";

const registry = createAdapterRegistry({ allowSandbox: true });
const http: HttpClient = async () => {
  throw new Error("Aucun appel attendu");
};
const context = (credentials: Record<string, string>, webhookUrl = "https://api.exemple.com/api/v1/webhooks/x"): AdapterContext => ({ credentials, settings: {}, http, webhookUrl });
const request = (rawUrl: string): PostbackRequest => ({ method: "GET", rawUrl, query: Object.fromEntries(new URL(rawUrl).searchParams), headers: {}, rawBody: "" });

test("BitLabs : un compte non validé ne se fait pas passer pour un jeton faux", async () => {
  const refusing = (body: unknown): AdapterContext => ({
    ...context({ appToken: "t", appSecret: "s" }),
    http: async () => {
      throw new HttpError("refus", 403, body);
    },
  });
  // Réponse réelle de BitLabs pour un compte éditeur en attente de validation.
  const pending = await registry.get("bitlabs").testConnection(refusing({ error: { details: { http: "403 Forbidden", msg: "publisher not verified" } }, status: "error" }));
  assert.equal(pending.ok, false);
  assert.match(pending.detail ?? "", /pas encore validé/);
  const wrong = await registry.get("bitlabs").testConnection(refusing(null));
  assert.equal(wrong.detail, "Jeton refusé");
});

test("BitLabs : vecteur publié dans sa documentation", () => {
  // https://developer.bitlabs.ai/docs/securing-callbacks-through-hashing
  const url = "https://publisher.com/complete?uid=8cc877ee-af19-488d-b28d-216fb866b996&val=500";
  const credentials = { appToken: "t", appSecret: "JLOIAUNMHFli7ZJOQVEzm98rzqnm9" };
  const signed = `${url}&hash=dbcd6bb8ca677344592842a52b4fca9bec36cd4b`;
  assert.deepEqual(registry.get("bitlabs").verify(context(credentials), request(signed)), { valid: true });
  assert.equal(registry.get("bitlabs").verify(context(credentials), request(signed.replace("val=500", "val=900"))).valid, false);
  assert.equal(registry.get("bitlabs").verify(context(credentials), request(url)).valid, false);
});

test("AdGem : signature HMAC-SHA256 de l'adresse", () => {
  const base = "https://api.exemple.com/api/v1/webhooks/adgem?player_id=u1&payout=1.5&transaction_id=t1&request_id=abc";
  const adapter = registry.get("adgem");
  const credentials = Object.fromEntries(adapter.credentials.map((field) => [field.key, "cle-adgem"]));
  assert.equal(adapter.verify(context(credentials), request(`${base}&verifier=${hmac("sha256", "cle-adgem", base)}`)).valid, true);
  assert.equal(adapter.verify(context(credentials), request(`${base}&verifier=${hmac("sha256", "autre", base)}`)).valid, false);
});

test("Lootably : empreinte, annulation et réponse attendue", () => {
  const adapter = registry.get("lootably");
  const credentials = { placementId: "p", apiKey: "k", postbackSecret: "secret" };
  const hash = sha256(`u1${"198.51.100.7"}${"1.2500"}${"0.8125"}secret`);
  const url = `https://api.exemple.com/x?userID=u1&transactionID=t9&ip=198.51.100.7&revenue=1.2500&currencyReward=0.8125&status=0&hash=${hash}`;
  assert.equal(adapter.verify(context(credentials), request(url)).valid, true);
  const event = adapter.parse(context(credentials), request(url));
  assert.equal(event.outcome, "REVERSED");
  assert.equal(event.grossMicros, 1_250_000n);
  assert.equal(adapter.acknowledge("accepted", { settings: {} }).body, "1");
  assert.equal(adapter.acknowledge("duplicate", { settings: {} }).body, "1");
});

test("champs non signés : Torox, Lootably, CPX et connecteur configurable", () => {
  const none = { settings: {} };
  assert.deepEqual(registry.get("torox").unsignedFields?.(none), ["transaction", "amount"]);
  assert.deepEqual(registry.get("lootably").unsignedFields?.(none), ["transaction"]);
  assert.deepEqual(registry.get("cpx").unsignedFields?.(none), ["amount"]);
  assert.equal("unsignedFields" in registry.get("bitlabs"), false);
  const configurable = registry.get("configurable");
  const settings = { paramTransaction: "tx", paramUser: "uid", paramPayout: "usd", signatureParam: "sig", signatureMode: "md5", signatureTemplate: "{uid}{tx}{usd}{secret}", ackBody: "OK" };
  assert.deepEqual(configurable.unsignedFields?.({ settings }), []);
  assert.deepEqual(configurable.unsignedFields?.({ settings: { ...settings, signatureTemplate: "{uid}{secret}" } }), ["transaction", "amount"]);
  assert.deepEqual(configurable.unsignedFields?.({ settings: { ...settings, signatureMode: "url-hmac-sha256", signatureTemplate: "" } }), []);
  assert.equal(configurable.callbackTemplate("https://a.b/c", { settings }), "https://a.b/c?tx={tx}&uid={uid}&usd={usd}&sig={sig}");
  assert.equal(configurable.acknowledge("accepted", { settings }).body, "OK");
  assert.equal(configurable.acknowledge("duplicate", { settings }).body, "OK");
  assert.equal(configurable.acknowledge("invalid", { settings }).status, 403);
  assert.equal(configurable.acknowledge("accepted", none).body, "1");
});

test("le bac à sable n'existe pas en production", () => {
  const production = createAdapterRegistry({ allowSandbox: false });
  assert.throws(() => production.get("sandbox"));
  const providers = createProviderRegistry({ paypal: { live: false }, airtel: { country: "MG", live: false, confirmed: false } });
  assert.throws(() => providers.get("sandbox"));
});

test("chaque adaptateur déclare ses secrets et son modèle de notification", () => {
  for (const key of ["bitlabs", "cpx", "adgem", "torox", "lootably"]) {
    const adapter = registry.get(key);
    assert.ok(adapter.credentials.some((field) => field.secret), key);
    assert.match(adapter.callbackTemplate("https://a.b/c", { settings: {} }), /^https:\/\/a\.b\/c\?/, key);
    assert.equal(adapter.verify(context(Object.fromEntries(adapter.credentials.map((field) => [field.key, "x"]))), request("https://a.b/c?x=1")).valid, false, key);
  }
});

const order = { idempotencyKey: "TSK-1", reference: "RET-1", amount: "5.00", currency: "USD", destinationType: "EMAIL_PAYPAL" as const, destination: "a@b.fr", holderName: "A" };

test("PayPal : une coupure après l'envoi donne une issue inconnue, jamais un échec", async () => {
  const answers = (failure: unknown): HttpClient =>
    (async (url: string) => {
      if (url.endsWith("/token")) return { status: 200, headers: {}, data: { access_token: "a", expires_in: 3600 } };
      throw failure;
    }) as unknown as HttpClient;
  const config = { clientId: "c", clientSecret: "s", live: false };
  const ambiguous = await createPayPal(config, answers(new HttpError("délai", 504, null, true))).send(order);
  assert.equal(ambiguous.status, "UNKNOWN");
  const refused = await createPayPal(config, answers(new HttpError("refus", 422, { name: "INSUFFICIENT_FUNDS" }))).send(order);
  assert.equal(refused.status, "FAILED");
  assert.equal(refused.errorCode, "INSUFFICIENT_FUNDS");
  const repeated = await createPayPal(config, answers(new HttpError("déjà vu", 409))).send(order);
  assert.equal(repeated.status, "UNKNOWN");
});

test("Airtel reste inactif sans confirmation explicite", () => {
  const ready = { clientId: "a", clientSecret: "b", pin: "1", publicKey: "k", country: "MG", live: false };
  assert.equal(createAirtel({ ...ready, confirmed: false }).isConfigured(), false);
  assert.equal(createAirtel({ ...ready, confirmed: true }).isConfigured(), true);
  assert.equal(manualProvider.automatic, false);
});

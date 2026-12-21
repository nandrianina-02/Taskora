import { parsePartnerUsd } from "@taskora/shared";
import {
  categoryFrom,
  cleanText,
  devicesFrom,
  firstOf,
  hmac,
  httpsUrl,
  isoCountries,
  md5,
  need,
  param,
  plainAck,
  readLooseCatalog,
  requireParam,
  safeEqual,
  setting,
  sha256,
  stripParam,
  usdParam,
  withParams,
  scalar,
} from "../helpers.js";
import type { AdapterContext, NormalizedGoal, NormalizedOffer, PartnerAdapter } from "../types.js";

/** Ramène une offre de format usuel au modèle commun, ou l'écarte. */
function readOffer(raw: Record<string, unknown>): NormalizedOffer | null {
  const id = firstOf(raw, "offerID", "offer_id", "id", "campaign_id", "oid");
  const title = cleanText(firstOf(raw, "name", "title", "offer_name", "oname"), 160);
  const countries = isoCountries(firstOf(raw, "countries", "country", "geo"));
  const goalsRaw = firstOf(raw, "goals", "events");
  const goals: NormalizedGoal[] = (Array.isArray(goalsRaw) ? (goalsRaw as Record<string, unknown>[]) : [])
    .map((goal) => {
      const amount = firstOf(goal, "revenue", "payout", "payout_usd", "amount");
      if (amount === undefined || !Number.isFinite(Number(amount))) return null;
      return {
        id: scalar(firstOf(goal, "goalID", "goal_id", "id")),
        name: cleanText(firstOf(goal, "description", "name", "goal_name"), 200),
        payoutMicros: parsePartnerUsd(amount as string | number),
        minutes: Number(firstOf(goal, "minutesUntilExpiration")) || undefined,
      };
    })
    .filter((goal): goal is NonNullable<typeof goal> => goal !== null && goal.id !== "");

  const revenue = firstOf(raw, "revenue", "payout", "payout_usd", "amount");
  const variable = revenue === "variable";
  let payout = 0n;
  if (goals.length) payout = goals.reduce((sum, goal) => sum + goal.payoutMicros, 0n);
  else if (!variable) {
    if (revenue === undefined || !Number.isFinite(Number(revenue))) return null;
    payout = parsePartnerUsd(revenue as string | number);
  }
  if (id === undefined || !title || countries.length === 0 || (!variable && payout <= 0n)) return null;

  return {
    externalId: scalar(id),
    category: categoryFrom(firstOf(raw, "categories", "category", "type", "vertical")),
    title,
    description: cleanText(firstOf(raw, "description", "short_description", "offer_desc")),
    requirements: cleanText(firstOf(raw, "restrictions", "requirements", "instructions", "call_to_action")),
    imageUrl: httpsUrl(firstOf(raw, "image", "icon", "image_url", "icon_url", "creative")),
    payoutMicros: payout,
    variable,
    countries,
    devices: devicesFrom(firstOf(raw, "devices", "device", "platform", "os")),
    goals: goals.length > 1 ? goals : [],
    launchUrl: httpsUrl(firstOf(raw, "link", "url", "tracking_url", "click_url", "offer_url")),
    repeatable: raw.multipleConversionsAllowed === true,
  };
}

const readOffers = (payload: unknown) => readLooseCatalog(payload).map(readOffer).filter((offer): offer is NormalizedOffer => offer !== null);

async function probe(run: () => Promise<{ status: number }>): Promise<{ ok: boolean; detail: string }> {
  try {
    const { status } = await run();
    return { ok: true, detail: `Réponse ${status}` };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

const catalogUrlField = {
  key: "catalogUrl",
  labelFr: "Adresse du catalogue",
  labelEn: "Catalogue address",
  secret: false,
  required: false,
  helpFr: "Adresse complète fournie par le partenaire après acceptation. Sans elle, seul le mur d'offres est proposé.",
  helpEn: "Full address given by the partner once approved. Without it, only the offerwall is available.",
};

const wallUrlField = {
  key: "wallUrl",
  labelFr: "Adresse du mur d'offres",
  labelEn: "Offerwall address",
  secret: false,
  required: false,
  helpFr: "Copiez le lien d'intégration du tableau de bord. {USER_ID} et {CLICK_ID} y seront remplacés.",
  helpEn: "Copy the integration link from the dashboard. {USER_ID} and {CLICK_ID} will be replaced.",
};

/** Remplit le lien d'intégration du partenaire, en encodant chaque valeur. */
function fillWall(template: string, userRef: string, clickId: string): string {
  return template.replaceAll("{USER_ID}", encodeURIComponent(userRef)).replaceAll("{CLICK_ID}", encodeURIComponent(clickId));
}

const hasCatalog = (context: AdapterContext) => Boolean(setting(context, "catalogUrl"));

// --- Lootably ---------------------------------------------------------------

const LOOTABLY_API = "https://api.lootably.com/api/v2/offers/get";

export const lootably: PartnerAdapter = {
  key: "lootably",
  name: "Lootably",
  documentation: "verified",
  documentationUrl: "https://documentation.lootably.com/docs/postbacks",
  capabilities: { catalog: true, personal: false, wall: true },
  credentials: [
    { key: "placementId", labelFr: "Identifiant de l'emplacement (Placement ID)", labelEn: "Placement ID", secret: false, required: true },
    { key: "apiKey", labelFr: "Clé d'API", labelEn: "API key", secret: true, required: true },
    { key: "postbackSecret", labelFr: "Secret des notifications (Postback Secret)", labelEn: "Postback secret", secret: true, required: true },
  ],
  settings: [wallUrlField],
  // L'empreinte couvre le membre, l'adresse et les montants, pas la transaction.
  unsignedFields: () => ["transaction"],

  callbackTemplate: (url) =>
    `${url}?userID={userID}&transactionID={transactionID}&ip={ip}&offerID={offerID}&offerName={offerName}&goalID={goalID}&goalName={goalName}&revenue={revenue}&currencyReward={currencyReward}&status={status}&sid2={sid2}&hash={hash}`,

  testConnection: (context) =>
    probe(() =>
      context.http(LOOTABLY_API, {
        method: "POST",
        json: { apiKey: need(context, "apiKey"), placementID: need(context, "placementId"), offerIDs: ["connection-test"] },
        timeoutMs: 12_000,
      }),
    ),

  async fetchOffers(context) {
    const { data } = await context.http<{ success?: boolean; message?: string }>(LOOTABLY_API, {
      method: "POST",
      json: { apiKey: need(context, "apiKey"), placementID: need(context, "placementId") },
      timeoutMs: 30_000,
      retries: 2,
    });
    if (data?.success === false) throw new Error(data.message ?? "Lootably a refusé la demande");
    return readOffers(data);
  },

  wallOffer: (context) => ({
    externalId: "wall",
    category: "SPONSORED",
    title: "Mur d'offres Lootably",
    description: "Applications, jeux et offres sponsorisées proposés par Lootably.",
    payoutMicros: 0n,
    variable: true,
    countries: [],
    devices: [],
    launchUrl: setting(context, "wallUrl"),
    repeatable: true,
  }),

  launchUrl(context, { offer, userRef, clickId }) {
    if (offer.externalId === "wall" || !offer.launchUrl) {
      const template = setting(context, "wallUrl");
      if (!template) throw new Error("Lien d'intégration Lootably non renseigné");
      return withParams(fillWall(template, userRef, clickId), { sid2: clickId });
    }
    return withParams(fillWall(offer.launchUrl.replaceAll("%7BUSER_ID%7D", "{USER_ID}").replaceAll("{userID}", "{USER_ID}"), userRef, clickId), { sid2: clickId });
  },

  verify(context, request) {
    const received = param(request, "hash");
    if (!received) return { valid: false, reason: "Signature absente" };
    const { userID = "", ip = "", revenue = "", currencyReward = "" } = request.query;
    const expected = sha256(`${userID}${ip}${revenue}${currencyReward}${need(context, "postbackSecret")}`);
    return safeEqual(received, expected) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },

  parse(_context, request) {
    const transaction = requireParam(request, "transactionID");
    const chargeback = param(request, "status") === "0";
    const goalId = param(request, "goalID");
    return {
      eventId: `${transaction}:${chargeback ? "0" : "1"}`,
      externalId: transaction,
      originalExternalId: chargeback ? transaction : undefined,
      userRef: requireParam(request, "userID"),
      clickId: param(request, "sid2"),
      offerExternalId: param(request, "offerID"),
      offerName: param(request, "offerName"),
      goalId,
      goalName: param(request, "goalName"),
      kind: goalId ? "GOAL" : "COMPLETE",
      outcome: chargeback ? "REVERSED" : "APPROVED",
      grossMicros: usdParam(request, "revenue"),
      ip: param(request, "ip"),
    };
  },

  // Lootably considère toute autre réponse que « 1 » comme un échec.
  acknowledge: plainAck(),
};

// --- AdGem ------------------------------------------------------------------

export const adgem: PartnerAdapter = {
  key: "adgem",
  name: "AdGem",
  documentation: "verified",
  documentationUrl: "https://docs.adgem.com/publisher-support/web-postback-setup",
  capabilities: { catalog: true, personal: false, wall: true },
  credentials: [
    { key: "appId", labelFr: "Identifiant de l'application (App ID)", labelEn: "App ID", secret: false, required: true },
    { key: "postbackKey", labelFr: "Clé des notifications (Postback Key)", labelEn: "Postback key", secret: true, required: true },
    { key: "apiToken", labelFr: "Jeton de l'API des offres", labelEn: "Offer API token", secret: true, required: false },
  ],
  settings: [catalogUrlField, wallUrlField],

  callbackTemplate: (url) =>
    `${url}?player_id={player_id}&transaction_id={transaction_id}&payout={payout}&amount={amount}&campaign_id={campaign_id}&offer_name={offer_name}&goal_id={goal_id}&goal_name={goal_name}&click_id={c1}&ip={ip}&country={country}`,

  async testConnection(context) {
    if (!hasCatalog(context)) {
      need(context, "appId");
      need(context, "postbackKey");
      return { ok: true, verified: false, detail: "Clés présentes ; aucun catalogue à interroger" };
    }
    return probe(() => context.http(setting(context, "catalogUrl")!, { headers: authHeader(context), timeoutMs: 12_000 }));
  },

  async fetchOffers(context) {
    if (!hasCatalog(context)) return [];
    const { data } = await context.http(setting(context, "catalogUrl")!, { headers: authHeader(context), timeoutMs: 30_000, retries: 2 });
    return readOffers(data);
  },

  wallOffer: () => ({
    externalId: "wall",
    category: "APP_GAME",
    title: "Jeux et applications AdGem",
    description: "Jeux à progression et applications à essayer, proposés par AdGem.",
    payoutMicros: 0n,
    variable: true,
    countries: [],
    devices: [],
    repeatable: true,
  }),

  launchUrl(context, { offer, userRef, clickId }) {
    if (offer.externalId !== "wall" && offer.launchUrl) return withParams(offer.launchUrl, { playerid: userRef, c1: clickId });
    const template = setting(context, "wallUrl");
    if (template) return withParams(fillWall(template, userRef, clickId), { c1: clickId });
    return withParams("https://api.adgem.com/v1/wall", { appid: need(context, "appId"), playerid: userRef, c1: clickId });
  },

  verify(context, request) {
    const { base, value } = stripParam(request.rawUrl, "verifier");
    if (!value) return { valid: false, reason: "Signature absente" };
    return safeEqual(value, hmac("sha256", need(context, "postbackKey"), base)) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },

  parse(_context, request) {
    const transaction = requireParam(request, "transaction_id");
    const gross = usdParam(request, "payout");
    const reversed = gross < 0n;
    const goalId = param(request, "goal_id");
    return {
      // AdGem garantit l'unicité de request_id pour chaque notification.
      eventId: param(request, "request_id") ?? `${transaction}:${reversed ? "r" : "c"}:${goalId ?? ""}`,
      externalId: goalId ? `${transaction}:${goalId}` : transaction,
      originalExternalId: reversed ? (goalId ? `${transaction}:${goalId}` : transaction) : undefined,
      userRef: requireParam(request, "player_id"),
      clickId: param(request, "click_id", "c1"),
      offerExternalId: param(request, "campaign_id"),
      offerName: param(request, "offer_name"),
      goalId,
      goalName: param(request, "goal_name"),
      kind: goalId ? "GOAL" : "COMPLETE",
      outcome: reversed ? "REVERSED" : "APPROVED",
      grossMicros: reversed ? -gross : gross,
      ip: param(request, "ip"),
      country: param(request, "country")?.toUpperCase(),
    };
  },

  // Les exemples d'AdGem renvoient 422 lorsqu'un vérificateur ne correspond pas.
  acknowledge: plainAck({ accepted: { body: "OK" }, duplicate: { body: "OK" }, invalid: { status: 422 } }),
};

function authHeader(context: AdapterContext): Record<string, string> {
  const token = context.credentials.apiToken;
  return token ? { authorization: `Bearer ${token}` } : {};
}

// --- Torox ------------------------------------------------------------------

/** Torox ne publie pas sa documentation : même réserve que pour CPX Research. */
export const torox: PartnerAdapter = {
  key: "torox",
  name: "Torox",
  documentation: "contract",
  documentationUrl: "https://torox.io/monetise/api/",
  capabilities: { catalog: true, personal: false, wall: true },
  credentials: [
    { key: "publisherId", labelFr: "Identifiant éditeur (Pub ID)", labelEn: "Publisher ID", secret: false, required: true },
    { key: "appId", labelFr: "Identifiant de l'application (App ID)", labelEn: "App ID", secret: false, required: true },
    { key: "secretKey", labelFr: "Clé secrète", labelEn: "Secret key", secret: true, required: true },
  ],
  settings: [catalogUrlField, wallUrlField],
  // La signature ne couvre que l'offre et le membre.
  unsignedFields: () => ["transaction", "amount"],

  callbackTemplate: (url) =>
    `${url}?id={id}&oid={oid}&oname={o_name}&event={event}&payout={payout}&amount={amount}&user_id={user_id}&subid1={subid1}&ip={ip_address}&sig={sig}`,

  async testConnection(context) {
    if (!hasCatalog(context)) {
      for (const key of ["publisherId", "appId", "secretKey"]) need(context, key);
      return { ok: true, verified: false, detail: "Clés présentes ; aucun catalogue à interroger" };
    }
    return probe(() => context.http(setting(context, "catalogUrl")!, { query: toroxQuery(context), timeoutMs: 12_000 }));
  },

  async fetchOffers(context) {
    if (!hasCatalog(context)) return [];
    const { data } = await context.http(setting(context, "catalogUrl")!, { query: toroxQuery(context), timeoutMs: 30_000, retries: 2 });
    return readOffers(data);
  },

  wallOffer: (context) => ({
    externalId: "wall",
    category: "SPONSORED",
    title: "Mur d'offres Torox",
    description: "Offres sponsorisées, jeux et applications proposés par Torox.",
    payoutMicros: 0n,
    variable: true,
    countries: [],
    devices: [],
    launchUrl: setting(context, "wallUrl"),
    repeatable: true,
  }),

  launchUrl(context, { offer, userRef, clickId }) {
    const wall = setting(context, "wallUrl");
    if (offer.externalId === "wall" || !offer.launchUrl) {
      if (!wall) throw new Error("Lien d'intégration Torox non renseigné");
      return withParams(fillWall(wall, userRef, clickId), { subid1: clickId });
    }
    return withParams(offer.launchUrl.replace(/\[USER_ID\]|%5BUSER_ID%5D/gi, encodeURIComponent(userRef)), { user_id: userRef, subid1: clickId });
  },

  verify(context, request) {
    const received = param(request, "sig");
    if (!received) return { valid: false, reason: "Signature absente" };
    const { oid = "", user_id = "" } = request.query;
    return safeEqual(received, md5(`${oid}-${user_id}-${need(context, "secretKey")}`)) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },

  parse(_context, request) {
    const id = requireParam(request, "id");
    const gross = usdParam(request, "payout");
    const reversed = gross < 0n || param(request, "status")?.toLowerCase() === "chargeback";
    return {
      eventId: `${id}:${reversed ? "r" : "c"}`,
      externalId: id,
      originalExternalId: reversed ? id : undefined,
      userRef: requireParam(request, "user_id"),
      clickId: param(request, "subid1"),
      offerExternalId: param(request, "oid"),
      offerName: param(request, "oname"),
      goalName: param(request, "event"),
      kind: param(request, "event") ? "GOAL" : "COMPLETE",
      outcome: reversed ? "REVERSED" : "APPROVED",
      grossMicros: gross < 0n ? -gross : gross,
      ip: param(request, "ip"),
    };
  },

  acknowledge: plainAck(),
};

function toroxQuery(context: AdapterContext) {
  return { pubid: need(context, "publisherId"), appid: need(context, "appId"), secretkey: need(context, "secretKey"), format: "json" };
}

import { parsePartnerUsd } from "@taskora/shared";
import { cleanText, firstOf, scalar, httpsUrl, md5, need, param, plainAck, readLooseCatalog, requireParam, safeEqual, setting, usdParam, withParams } from "../helpers.js";
import type { AdapterContext, NormalizedOffer, PartnerAdapter } from "../types.js";

const WALL = "https://offers.cpx-research.com/index.php";
const API = "https://live-api.cpx-research.com/api/get-surveys.php";

/** Empreinte attachée à l'utilisateur, pour qu'on ne puisse pas en changer dans l'URL. */
const userHash = (context: AdapterContext, userRef: string) => md5(`${userRef}-${need(context, "secureHash")}`);

/**
 * La documentation de CPX Research n'est accessible qu'aux éditeurs inscrits.
 * Le format ci-dessous est celui de l'intégration courante ; l'activation reste
 * bloquée tant que « signature testée » n'est pas confirmé dans
 * l'administration.
 */
export const cpx: PartnerAdapter = {
  key: "cpx",
  name: "CPX Research",
  documentation: "contract",
  documentationUrl: "https://publisher.cpx-research.com",
  capabilities: { catalog: false, personal: true, wall: true },
  credentials: [
    { key: "appId", labelFr: "Identifiant de l'application (App ID)", labelEn: "App ID", secret: false, required: true },
    { key: "secureHash", labelFr: "Clé de hachage (Secure Hash)", labelEn: "Secure hash key", secret: true, required: true },
  ],
  // L'empreinte ne couvre que la transaction : le montant n'est pas protégé.
  unsignedFields: () => ["amount"],
  settings: [{ key: "apiUrl", labelFr: "Adresse de l'API des sondages", labelEn: "Survey API address", secret: false, required: false, helpFr: "À renseigner si CPX vous en communique une autre.", helpEn: "Fill in if CPX gives you a different one." }],

  callbackTemplate: (url) =>
    `${url}?status={status}&trans_id={trans_id}&user_id={user_id}&sub_id={subid_1}&amount_usd={amount_usd}&offer_id={offer_ID}&type={type}&ip_click={ip_click}&hash={secure_hash}`,

  async testConnection(context) {
    try {
      const { data } = await context.http<{ status?: string }>(setting(context, "apiUrl") ?? API, {
        query: { app_id: need(context, "appId"), ext_user_id: "connection-test", secure_hash: userHash(context, "connection-test"), output_method: "api", limit: 1 },
        timeoutMs: 10_000,
      });
      const status = typeof data === "object" && data ? data.status : undefined;
      return { ok: status !== "error", detail: status ? `Réponse « ${status} »` : "Réponse reçue" };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  },

  async fetchPersonalOffers(context, user) {
    const { data } = await context.http(setting(context, "apiUrl") ?? API, {
      query: {
        app_id: need(context, "appId"),
        ext_user_id: user.userRef,
        secure_hash: userHash(context, user.userRef),
        output_method: "api",
        ip_user: user.ip,
        user_agent: user.userAgent,
        limit: 40,
      },
      timeoutMs: 8_000,
    });
    const result: NormalizedOffer[] = [];
    for (const survey of readLooseCatalog(data)) {
      const id = firstOf(survey, "id", "survey_id");
      const payout = firstOf(survey, "payout_publisher_usd", "payout_usd");
      const url = httpsUrl(firstOf(survey, "href_new", "href"));
      if (id === undefined || payout === undefined || !url) continue;
      result.push({
        externalId: `survey:${scalar(id)}`,
        category: "SURVEY",
        title: cleanText(firstOf(survey, "category", "type"), 120) || "Sondage",
        description: "",
        payoutMicros: parsePartnerUsd(payout as string | number),
        countries: [user.country],
        devices: [],
        minutes: Number(firstOf(survey, "loi")) || undefined,
        launchUrl: url,
      });
    }
    return result;
  },

  wallOffer: () => ({
    externalId: "wall",
    category: "SURVEY",
    title: "Sondages CPX Research",
    description: "Études d'opinion proposées par CPX Research dans votre pays.",
    payoutMicros: 0n,
    variable: true,
    countries: [],
    devices: [],
    launchUrl: WALL,
    repeatable: true,
  }),

  launchUrl(context, { offer, userRef, clickId }) {
    if (offer.externalId === "wall" || !offer.launchUrl) {
      return withParams(WALL, { app_id: need(context, "appId"), ext_user_id: userRef, secure_hash: userHash(context, userRef), subid_1: clickId });
    }
    return withParams(offer.launchUrl, { subid_1: clickId });
  },

  verify(context, request) {
    const received = param(request, "hash", "secure_hash");
    const transaction = param(request, "trans_id");
    if (!received || !transaction) return { valid: false, reason: "Signature absente" };
    return safeEqual(received, md5(`${transaction}-${need(context, "secureHash")}`)) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },

  parse(_context, request) {
    const transaction = requireParam(request, "trans_id");
    const status = requireParam(request, "status");
    const reversed = status === "2";
    const type = param(request, "type")?.toLowerCase();
    return {
      // La même transaction revient avec le statut 2 lorsqu'elle est annulée :
      // ce sont deux évènements distincts pour une seule conversion.
      eventId: `${transaction}:${status}`,
      externalId: transaction,
      originalExternalId: reversed ? transaction : undefined,
      userRef: requireParam(request, "user_id"),
      clickId: param(request, "sub_id", "subid_1"),
      offerExternalId: param(request, "offer_id") ? `survey:${param(request, "offer_id")}` : undefined,
      kind: type === "out" ? "SCREENOUT" : type === "bonus" ? "BONUS" : "COMPLETE",
      outcome: reversed ? "REVERSED" : "APPROVED",
      grossMicros: reversed ? 0n : usdParam(request, "amount_usd"),
      ip: param(request, "ip_click"),
    };
  },

  acknowledge: plainAck(),
};

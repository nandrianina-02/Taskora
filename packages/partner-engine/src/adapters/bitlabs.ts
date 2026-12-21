import { HttpError, parsePartnerUsd } from "@taskora/shared";
import { categoryFrom, cleanText, hmac, httpsUrl, need, param, plainAck, requireParam, safeEqual, setting, stripParam, usdParam, withParams } from "../helpers.js";
import type { NormalizedOffer, PartnerAdapter } from "../types.js";

const API = "https://api.bitlabs.ai";
const WALL = "https://web.bitlabs.ai/";

interface Survey {
  id: string | number;
  type?: string;
  click_url?: string;
  cpi?: string | number;
  loi?: number;
  category?: { name?: string };
  country?: string;
}

interface Offer {
  id: string | number;
  anchor?: string;
  description?: string;
  requirements?: string;
  click_url?: string;
  icon_url?: string;
  categories?: string[];
  is_game?: boolean;
  disclaimer?: string;
  events?: { uuid: string; name?: string; payable?: boolean; payout?: string | number; ttc_minutes?: number }[];
}

/**
 * BitLabs calcule sondages et offres pour une personne donnée : il n'existe pas
 * de catalogue commun fiable par pays. On interroge donc l'API au moment où
 * l'utilisateur consulte la page, sans rien transmettre d'autre que son
 * pseudonyme et son adresse IP, exigée pour le ciblage.
 */
/**
 * Raison d'un refus de l'API. BitLabs répond 403 aussi bien pour un jeton
 * faux que pour un compte éditeur pas encore validé : sans son message, on
 * ferait chercher une erreur de saisie qui n'existe pas.
 */
function refusal(error: unknown): string {
  if (!(error instanceof HttpError)) return error instanceof Error ? error.message : String(error);
  if (error.status !== 401 && error.status !== 403) return error.message;
  const body = error.body as { error?: { details?: { msg?: unknown } } } | null;
  const reason = typeof body?.error?.details?.msg === "string" ? body.error.details.msg : "";
  if (/not verified/i.test(reason)) return "Compte éditeur pas encore validé par BitLabs : l'API reste fermée jusqu'à sa validation";
  return reason ? `Accès refusé par BitLabs (${reason.slice(0, 120)})` : "Jeton refusé";
}

export const bitlabs: PartnerAdapter = {
  key: "bitlabs",
  name: "BitLabs",
  documentation: "verified",
  documentationUrl: "https://developer.bitlabs.ai/docs/callbacks",
  capabilities: { catalog: false, personal: true, wall: true },
  credentials: [
    { key: "appToken", labelFr: "Jeton de l'application (API Token)", labelEn: "App token (API Token)", secret: true, required: true },
    { key: "appSecret", labelFr: "Secret de l'application (App Secret)", labelEn: "App secret", secret: true, required: true, helpFr: "Sert à vérifier la signature des notifications.", helpEn: "Used to verify callback signatures." },
  ],
  settings: [],

  callbackTemplate: (url) =>
    `${url}?uid=[%USER:UID%]&tx=[%TX%]&usd=[%VALUE:USD%]&activity=[%ACTIVITY:TYPE%]&type=[%TYPE%]&ref=[%REF%]&click_id=[%CLICK_ID%]`,

  async testConnection(context) {
    try {
      const { status } = await context.http(`${API}/v2/client/surveys`, {
        headers: { "x-api-token": need(context, "appToken"), "x-user-id": "taskora-connection-test" },
        query: { sdk: "IFRAME" },
        timeoutMs: 10_000,
      });
      return { ok: true, detail: `Réponse ${status}` };
    } catch (error) {
      return { ok: false, detail: refusal(error) };
    }
  },

  async fetchPersonalOffers(context, user) {
    const headers = { "x-api-token": need(context, "appToken"), "x-user-id": user.userRef };
    const [surveys, offers] = await Promise.all([
      context.http<{ data?: { surveys?: Survey[] } }>(`${API}/v2/client/surveys`, {
        headers,
        query: { sdk: "IFRAME", client_ip: user.ip, client_useragent: user.userAgent },
        timeoutMs: 8_000,
      }),
      // Un échec des offres ne doit pas masquer les sondages, et inversement.
      context
        .http<{ data?: { offers?: Offer[] } }>(`${API}/v2/client/offers`, {
          headers,
          query: { client_ip: user.ip, client_user_agent: user.userAgent, limit: 60 },
          timeoutMs: 8_000,
        })
        .catch(() => null),
    ]);

    const result: NormalizedOffer[] = [];
    for (const survey of surveys.data.data?.surveys ?? []) {
      const url = httpsUrl(survey.click_url);
      if (!url || survey.type === "start_bonus" || survey.cpi === undefined) continue;
      const minutes = survey.loi ? Math.round(survey.loi) : undefined;
      result.push({
        externalId: `survey:${survey.id}`,
        category: "SURVEY",
        title: survey.category?.name ? cleanText(survey.category.name, 120) : "Sondage",
        description: "",
        payoutMicros: parsePartnerUsd(survey.cpi),
        countries: [user.country],
        devices: [],
        minutes,
        launchUrl: url,
      });
    }
    for (const offer of offers?.data.data?.offers ?? []) {
      const url = httpsUrl(offer.click_url);
      const goals = (offer.events ?? [])
        .filter((event) => event.payable && event.payout !== undefined)
        .map((event) => ({
          id: event.uuid,
          name: cleanText(event.name, 200),
          payoutMicros: parsePartnerUsd(event.payout!),
          minutes: event.ttc_minutes,
        }));
      const total = goals.reduce((sum, goal) => sum + goal.payoutMicros, 0n);
      if (!url || !offer.anchor || total <= 0n) continue;
      result.push({
        externalId: `offer:${offer.id}`,
        category: offer.is_game ? "APP_GAME" : categoryFrom(offer.categories),
        title: cleanText(offer.anchor, 160),
        description: cleanText(offer.description),
        requirements: cleanText([offer.requirements, offer.disclaimer].filter(Boolean).join("\n\n")),
        imageUrl: httpsUrl(offer.icon_url),
        payoutMicros: total,
        countries: [user.country],
        devices: [],
        goals: goals.length > 1 ? goals : [],
        launchUrl: url,
      });
    }
    return result;
  },

  wallOffer: () => ({
    externalId: "wall",
    category: "SURVEY",
    title: "Sondages BitLabs",
    description: "Tous les sondages proposés par BitLabs dans votre pays, mis à jour en direct.",
    payoutMicros: 0n,
    variable: true,
    countries: [],
    devices: [],
    launchUrl: WALL,
    repeatable: true,
  }),

  launchUrl(context, { offer, userRef, clickId, locale }) {
    if (offer.externalId === "wall" || !offer.launchUrl) {
      return withParams(WALL, { uid: userRef, token: need(context, "appToken"), click_id: clickId, display_mode: setting(context, "displayMode") ?? "all", lang: locale });
    }
    return withParams(offer.launchUrl, { click_id: clickId });
  },

  verify(context, request) {
    // La signature couvre l'URL brute, sans le segment « hash » ajouté en fin.
    const { base, value } = stripParam(request.rawUrl, "hash");
    if (!value) return { valid: false, reason: "Signature absente" };
    return safeEqual(value, hmac("sha1", need(context, "appSecret"), base)) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },

  parse(_context, request) {
    const tx = requireParam(request, "tx");
    const gross = usdParam(request, "usd", "raw");
    const reconciliation = param(request, "activity")?.toUpperCase() === "RECONCILIATION";
    const type = param(request, "type")?.toUpperCase();
    const common = {
      eventId: tx,
      externalId: tx,
      userRef: requireParam(request, "uid"),
      clickId: param(request, "click_id"),
      offerName: param(request, "offer_name"),
      grossMicros: gross,
    };
    if (reconciliation) {
      // BitLabs demande de se fier au type d'activité, jamais au signe du montant.
      return { ...common, kind: "COMPLETE", outcome: "ADJUSTED", originalExternalId: requireParam(request, "ref") };
    }
    return { ...common, kind: type === "SCREENOUT" ? "SCREENOUT" : "COMPLETE", outcome: "APPROVED" };
  },

  // Seul un code 200 arrête les nouvelles tentatives de BitLabs.
  acknowledge: plainAck({ accepted: { body: "OK" }, duplicate: { body: "OK" } }),
};

import { hmac, md5, need, param, plainAck, readLooseCatalog, requireParam, safeEqual, setting, sha1, sha256, stripParam, usdParam, withParams } from "../helpers.js";
import type { FieldSpec, NormalizedEvent, NormalizedOffer, PartnerAdapter } from "../types.js";

const field = (key: string, labelFr: string, labelEn: string, required = false, helpFr?: string, helpEn?: string): FieldSpec => ({
  key,
  labelFr,
  labelEn,
  secret: false,
  required,
  helpFr,
  helpEn,
});

/**
 * Adaptateur sans code : il couvre les réseaux dont le postback suit l'un des
 * schémas courants (empreinte d'une suite de paramètres, ou HMAC de l'URL).
 * C'est lui qui permet d'ajouter un partenaire depuis l'administration
 * (CDC 32), sans attendre un développement.
 */
export const configurable: PartnerAdapter = {
  key: "configurable",
  name: "Partenaire configurable",
  documentation: "contract",
  capabilities: { catalog: false, personal: false, wall: true },
  credentials: [{ key: "secret", labelFr: "Clé secrète de signature", labelEn: "Signature secret key", secret: true, required: true }],
  settings: [
    field("wallUrl", "Lien du mur d'offres", "Offerwall link", true, "{USER_ID} et {CLICK_ID} seront remplacés.", "{USER_ID} and {CLICK_ID} will be replaced."),
    field("wallTitle", "Titre affiché", "Displayed title", true),
    field("wallDescription", "Description affichée", "Displayed description"),
    field("wallCategory", "Catégorie (SURVEY, APP_GAME, SPONSORED, VISIT, VIDEO)", "Category (SURVEY, APP_GAME, SPONSORED, VISIT, VIDEO)"),
    field("signatureMode", "Signature : md5, sha1, sha256, hmac-sha1, hmac-sha256, url-hmac-sha1, url-hmac-sha256", "Signature: md5, sha1, sha256, hmac-sha1, hmac-sha256, url-hmac-sha1, url-hmac-sha256", true),
    field("signatureParam", "Nom du paramètre de signature", "Signature parameter name", true),
    field("signatureTemplate", "Texte signé", "Signed text", false, "Exemple : {user_id}{tx}{payout}{secret}. Inutile pour les modes « url-hmac ».", "Example: {user_id}{tx}{payout}{secret}. Not needed for url-hmac modes."),
    field("paramTransaction", "Paramètre : transaction", "Parameter: transaction", true),
    field("paramUser", "Paramètre : utilisateur", "Parameter: user", true),
    field("paramPayout", "Paramètre : revenu en USD", "Parameter: USD revenue", true),
    field("paramClick", "Paramètre : référence de clic", "Parameter: click reference"),
    field("paramOffer", "Paramètre : offre", "Parameter: offer"),
    field("paramOfferName", "Paramètre : titre de l'offre", "Parameter: offer title"),
    field("paramStatus", "Paramètre : statut", "Parameter: status"),
    field("reversedValues", "Valeurs de statut signifiant une annulation", "Status values meaning a reversal", false, "Séparées par des virgules.", "Comma separated."),
    field("ackBody", "Réponse attendue par le partenaire", "Answer expected by the partner", false, "Texte renvoyé quand la notification est acceptée. Par défaut : 1.", "Text returned when the notification is accepted. Default: 1."),
  ],

  // L'adresse se déduit des noms de paramètres saisis : chaque partenaire a ses
  // propres macros, que l'équipe remplace par celles de son tableau de bord.
  callbackTemplate(url, context) {
    const names = ["paramTransaction", "paramUser", "paramPayout", "paramClick", "paramOffer", "paramOfferName", "paramStatus", "signatureParam"]
      .map((key) => setting(context, key))
      .filter((name): name is string => name !== undefined);
    if (names.length === 0) return url;
    return `${url}?${[...new Set(names)].map((name) => `${encodeURIComponent(name)}={${name}}`).join("&")}`;
  },

  // Un texte signé qui omet la transaction ou le montant les laisse modifiables
  // par quiconque a vu une notification valide.
  unsignedFields(context) {
    const mode = setting(context, "signatureMode") ?? "";
    if (mode.startsWith("url-hmac")) return [];
    const template = setting(context, "signatureTemplate") ?? "";
    const covered = (key: string) => {
      const name = setting(context, key);
      return name !== undefined && template.includes(`{${name}}`);
    };
    const missing: ("transaction" | "amount")[] = [];
    if (!covered("paramTransaction")) missing.push("transaction");
    if (!covered("paramPayout")) missing.push("amount");
    return missing;
  },

  // Rien à interroger chez le partenaire : seule une notification de test
  // signée prouvera que la configuration est juste.
  async testConnection(context) {
    need(context, "secret");
    const missing = this.settings.filter((spec) => spec.required && !setting(context, spec.key)).map((spec) => spec.labelFr);
    return missing.length ? { ok: false, detail: `À renseigner : ${missing.join(", ")}` } : { ok: true, verified: false, detail: "Configuration complète ; envoyez une notification de test depuis le partenaire" };
  },

  wallOffer: (context) => ({
    externalId: "wall",
    category: (setting(context, "wallCategory") as NormalizedOffer["category"] | undefined) ?? "SPONSORED",
    title: setting(context, "wallTitle") ?? "Mur d'offres",
    description: setting(context, "wallDescription") ?? "",
    payoutMicros: 0n,
    variable: true,
    countries: [],
    devices: [],
    launchUrl: setting(context, "wallUrl"),
    repeatable: true,
  }),

  launchUrl(context, { userRef, clickId }) {
    const template = setting(context, "wallUrl");
    if (!template) throw new Error("Lien du mur d'offres non renseigné");
    return withParams(template.replaceAll("{USER_ID}", encodeURIComponent(userRef)).replaceAll("{CLICK_ID}", encodeURIComponent(clickId)), {});
  },

  verify(context, request) {
    const name = setting(context, "signatureParam");
    const mode = setting(context, "signatureMode");
    if (!name || !mode) return { valid: false, reason: "Signature non configurée" };
    const secret = need(context, "secret");
    const { base, value } = stripParam(request.rawUrl, name);
    if (!value) return { valid: false, reason: "Signature absente" };

    let expected: string;
    if (mode === "url-hmac-sha1" || mode === "url-hmac-sha256") {
      expected = hmac(mode === "url-hmac-sha1" ? "sha1" : "sha256", secret, base);
    } else {
      const template = setting(context, "signatureTemplate");
      if (!template) return { valid: false, reason: "Texte signé non configuré" };
      // Une signature qui ne dépend pas du secret serait forgeable par tous.
      if (!mode.startsWith("hmac") && !template.includes("{secret}")) return { valid: false, reason: "Le texte signé doit contenir {secret}" };
      const text = template.replace(/\{([A-Za-z0-9_]+)\}/g, (_match, key: string) => (key === "secret" ? secret : (request.query[key] ?? "")));
      switch (mode) {
        case "md5": expected = md5(text); break;
        case "sha1": expected = sha1(text); break;
        case "sha256": expected = sha256(text); break;
        case "hmac-sha1": expected = hmac("sha1", secret, text); break;
        case "hmac-sha256": expected = hmac("sha256", secret, text); break;
        default: return { valid: false, reason: "Mode de signature inconnu" };
      }
    }
    return safeEqual(value, expected) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },

  parse(context, request): NormalizedEvent {
    const name = (key: string) => setting(context, key) ?? `__${key}__`;
    const transaction = requireParam(request, name("paramTransaction"));
    const gross = usdParam(request, name("paramPayout"));
    const status = param(request, name("paramStatus"));
    const reversedValues = (setting(context, "reversedValues") ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    const reversed = gross < 0n || (status !== undefined && reversedValues.includes(status.toLowerCase()));
    return {
      eventId: `${transaction}:${reversed ? "r" : "c"}`,
      externalId: transaction,
      originalExternalId: reversed ? transaction : undefined,
      userRef: requireParam(request, name("paramUser")),
      clickId: param(request, name("paramClick")),
      offerExternalId: param(request, name("paramOffer")),
      offerName: param(request, name("paramOfferName")),
      kind: "COMPLETE",
      outcome: reversed ? "REVERSED" : "APPROVED",
      grossMicros: gross < 0n ? -gross : gross,
    };
  },

  // Un doublon reçoit la même réponse qu'une première réception : sinon le
  // partenaire le renverrait sans fin.
  acknowledge(kind, context) {
    const body = setting(context, "ackBody");
    return plainAck(body ? { accepted: { body }, duplicate: { body } } : {})(kind);
  },
};

/** Missions créées par Taskora : aucune notification externe n'est recevable. */
export const internal: PartnerAdapter = {
  key: "internal",
  name: "Taskora",
  documentation: "internal",
  capabilities: { catalog: false, personal: false, wall: false },
  credentials: [],
  settings: [],
  callbackTemplate: () => "",
  testConnection: async () => ({ ok: true, detail: "Missions internes" }),
  launchUrl: () => "",
  verify: () => ({ valid: false, reason: "Aucune notification externe attendue" }),
  parse: () => {
    throw new Error("Les missions internes ne reçoivent pas de notification");
  },
  acknowledge: plainAck(),
};

/**
 * Réseau factice des environnements de développement et de recette. Le
 * registre d'adaptateurs refuse de le fournir en production : une conversion
 * inventée ne doit jamais pouvoir créditer un vrai portefeuille (CDC 32).
 */
export const sandbox: PartnerAdapter = {
  key: "sandbox",
  name: "Bac à sable",
  documentation: "internal",
  capabilities: { catalog: true, personal: true, wall: false },
  credentials: [{ key: "secret", labelFr: "Secret", labelEn: "Secret", secret: true, required: true }],
  settings: [],
  callbackTemplate: (url) => `${url}?tx={tx}&user={user}&click={click}&offer={offer}&usd={usd}&status={status}&sig={sig}`,
  testConnection: async (context) => {
    need(context, "secret");
    return { ok: true, detail: "Environnement de test" };
  },
  fetchOffers: async (context) => {
    const raw = setting(context, "offers");
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return readLooseCatalog(list).map((item) => ({ ...(item as unknown as NormalizedOffer), payoutMicros: BigInt(String(item.payoutMicros)) , goals: ((item.goals as { id: string; name: string; payoutMicros: string }[] | undefined) ?? []).map((goal) => ({ ...goal, payoutMicros: BigInt(goal.payoutMicros) })) }));
  },
  fetchPersonalOffers: async (_context, user) =>
    [12, 7, 18].map((minutes, index) => ({
      externalId: `survey:${user.userRef.slice(0, 6)}-${index + 1}`,
      category: "SURVEY" as const,
      title: ["Habitudes de consommation", "Applications mobiles", "Santé et bien-être"][index],
      description: "",
      payoutMicros: BigInt([620_000, 340_000, 910_000][index]),
      countries: [user.country],
      devices: [],
      minutes,
      launchUrl: "https://example.com/sondage",
    })),
  launchUrl: (_context, { offer, clickId, userRef }) => withParams(offer.launchUrl ?? "https://example.com/mission", { click: clickId, user: userRef }),
  verify(context, request) {
    const { base, value } = stripParam(request.rawUrl, "sig");
    if (!value) return { valid: false, reason: "Signature absente" };
    return safeEqual(value, hmac("sha256", need(context, "secret"), base)) ? { valid: true } : { valid: false, reason: "Signature incorrecte" };
  },
  parse(_context, request) {
    const transaction = requireParam(request, "tx");
    const status = param(request, "status") ?? "approved";
    const outcome = ({ approved: "APPROVED", pending: "PENDING", rejected: "REJECTED", reversed: "REVERSED", adjusted: "ADJUSTED" } as const)[status] ?? "APPROVED";
    const goalId = param(request, "goal");
    return {
      eventId: param(request, "event") ?? `${transaction}:${status}`,
      externalId: transaction,
      originalExternalId: outcome === "REVERSED" ? transaction : param(request, "ref"),
      userRef: param(request, "user"),
      clickId: param(request, "click"),
      offerExternalId: param(request, "offer"),
      goalId,
      goalName: param(request, "goalName"),
      kind: goalId ? "GOAL" : "COMPLETE",
      outcome,
      grossMicros: usdParam(request, "usd"),
      country: param(request, "country"),
    };
  },
  acknowledge: plainAck(),
};

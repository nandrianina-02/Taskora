export const LOCALES = ["fr", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "fr";

export function asLocale(value: unknown): Locale {
  return value === "en" ? "en" : "fr";
}

export const CATEGORY_CODES = ["SURVEY", "APP_GAME", "SPONSORED", "VISIT", "VIDEO", "MICROTASK"] as const;
export type CategoryCode = (typeof CATEGORY_CODES)[number];

export const OFFER_SORTS = ["recommended", "recent", "reward", "duration"] as const;
export type OfferSort = (typeof OFFER_SORTS)[number];

export const TICKET_CATEGORIES = [
  "ACCOUNT",
  "MISSION_NOT_CREDITED",
  "REWARD_REJECTED",
  "WITHDRAWAL",
  "VERIFICATION",
  "TECHNICAL",
  "OTHER",
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const CONTACT_TOPICS = ["GENERAL", "ACCOUNT", "PARTNERSHIP", "PRESS", "PRIVACY", "SECURITY"] as const;

/** Niveaux de vérification cumulatifs (CDC 4.4). */
export const VERIFICATION_LEVELS = {
  NONE: 0,
  EMAIL: 1,
  PHONE: 2,
  IDENTITY: 3,
  APPROVED: 4,
} as const;

/**
 * Les notifications sont regroupées pour que l'utilisateur règle six choix
 * plutôt que vingt. « security » et « withdrawals » restent toujours actives
 * dans l'application : les couper priverait d'une alerte utile.
 */
export const NOTIFICATION_GROUPS = ["missions", "rewards", "withdrawals", "security", "support", "referrals"] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
export const MANDATORY_GROUPS: readonly NotificationGroup[] = ["security", "withdrawals"];

export const NOTIFICATION_TYPES = {
  WELCOME: "missions",
  OFFER_NEW: "missions",
  OFFER_STARTED: "missions",
  OFFER_REJECTED: "missions",
  SUBMISSION_APPROVED: "missions",
  SUBMISSION_REJECTED: "missions",
  DISPUTE_RESOLVED: "missions",
  REWARD_PENDING: "rewards",
  REWARD_AVAILABLE: "rewards",
  REWARD_REVERSED: "rewards",
  BONUS_CREDITED: "rewards",
  ADJUSTMENT_APPLIED: "rewards",
  WITHDRAWAL_REQUESTED: "withdrawals",
  WITHDRAWAL_PAID: "withdrawals",
  WITHDRAWAL_FAILED: "withdrawals",
  WITHDRAWAL_REJECTED: "withdrawals",
  VERIFICATION_REQUIRED: "security",
  VERIFICATION_DECIDED: "security",
  SECURITY_NEW_LOGIN: "security",
  SECURITY_PASSWORD_CHANGED: "security",
  SECURITY_METHOD_ADDED: "security",
  ACCOUNT_STATUS: "security",
  SUPPORT_REPLY: "support",
  REFERRAL_JOINED: "referrals",
  REFERRAL_REWARDED: "referrals",
  DATA_EXPORT_READY: "security",
  DELETION_CANCELLED: "security",
} as const satisfies Record<string, NotificationGroup>;
export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export const CONTENT_SLUGS = [
  "terms",
  "privacy",
  "cookies",
  "rewards-policy",
  "withdrawal-policy",
  "antifraud",
] as const;
export type ContentSlug = (typeof CONTENT_SLUGS)[number];

/** Textes dont l'acceptation est exigée à l'inscription (CDC 4.1). */
export const CONSENT_DOCUMENTS: readonly ContentSlug[] = ["terms", "privacy"];

/**
 * Points à contrôler avant d'activer un partenaire (CDC 25). L'activation est
 * refusée tant que chacun n'a pas été confirmé par une personne nommée.
 */
export const COMPLIANCE_ITEMS = [
  "gptModel",
  "cashRedistribution",
  "countries",
  "traffic",
  "vpn",
  "sharedDevices",
  "formats",
  "tracking",
  "conversionPolicy",
  "reversals",
  "publisherPayment",
  "signatureTested",
] as const;
export type ComplianceItem = (typeof COMPLIANCE_ITEMS)[number];

/** Seuils de niveau, en points d'expérience (CDC 30, P2). Purement honorifiques. */
export const LEVELS = [
  { level: 1, xp: 0 },
  { level: 2, xp: 100 },
  { level: 3, xp: 300 },
  { level: 4, xp: 800 },
  { level: 5, xp: 2000 },
  { level: 6, xp: 5000 },
] as const;

export function levelFor(xp: number): { level: number; xp: number; current: number; next: number | null } {
  let index = 0;
  for (let i = 0; i < LEVELS.length; i += 1) if (xp >= LEVELS[i].xp) index = i;
  return { level: LEVELS[index].level, xp, current: LEVELS[index].xp, next: LEVELS[index + 1]?.xp ?? null };
}

export const FILE_RULES = {
  avatar: { maxBytes: 2 * 1024 * 1024, mimes: ["image/png", "image/jpeg", "image/webp"] },
  proof: { maxBytes: 8 * 1024 * 1024, mimes: ["image/png", "image/jpeg", "image/webp", "application/pdf"] },
  support: { maxBytes: 8 * 1024 * 1024, mimes: ["image/png", "image/jpeg", "image/webp", "application/pdf"] },
  payment: { maxBytes: 8 * 1024 * 1024, mimes: ["image/png", "image/jpeg", "application/pdf"] },
} as const;
export type FilePurpose = keyof typeof FILE_RULES;

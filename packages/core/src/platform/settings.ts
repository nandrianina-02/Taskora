import type { AnyDatabase, Prisma } from "@taskora/database";
import { z } from "zod";
import { DomainError } from "./errors.js";

type Group = "rewards" | "withdrawals" | "referral" | "fraud" | "offers" | "platform" | "privacy";

interface Definition<T> {
  group: Group;
  /** Une modification exige la permission « settings.financial » et un motif. */
  financial: boolean;
  schema: z.ZodType<T>;
  fallback: T;
  kind: "bps" | "usd" | "number" | "boolean" | "text" | "countries" | "choice";
  choices?: readonly string[];
  labelFr: string;
  labelEn: string;
  helpFr?: string;
  helpEn?: string;
  /** Lisible sans authentification, pour le site public. */
  public?: boolean;
}

const bps = z.number().int().min(0).max(10_000);
const usd = z.string().regex(/^\d{1,9}(\.\d{1,6})?$/);
const count = z.number().int().min(0).max(1_000_000);
const define = <T>(definition: Definition<T>) => definition;

/**
 * Tous les réglages administrables (CDC 16.7), avec une valeur par défaut
 * prudente. La base ne contient que les valeurs modifiées : un nouveau réglage
 * n'exige donc aucune migration.
 */
export const SETTINGS = {
  "rewards.userBps": define({ group: "rewards", financial: true, public: true, schema: bps, fallback: 6500, kind: "bps", labelFr: "Part reversée à l'utilisateur", labelEn: "Share paid to the user" }),
  "rewards.reserveBps": define({ group: "rewards", financial: true, public: true, schema: bps, fallback: 1000, kind: "bps", labelFr: "Part mise en réserve", labelEn: "Share kept in reserve", helpFr: "Couvre les annulations tardives et les frais. Le reste constitue la commission.", helpEn: "Covers late reversals and fees. The remainder is the commission." }),
  "rewards.reviewHoldDays": define({ group: "rewards", financial: true, schema: count, fallback: 14, kind: "number", labelFr: "Délai supplémentaire pour une récompense signalée (jours)", labelEn: "Extra hold for a flagged reward (days)" }),
  "rewards.maxSingle": define({ group: "rewards", financial: true, schema: usd, fallback: "150.00", kind: "usd", labelFr: "Au-delà, une récompense est vérifiée à la main", labelEn: "Rewards above this are checked by hand" }),

  "withdrawals.paused": define({ group: "withdrawals", financial: true, public: true, schema: z.boolean(), fallback: false, kind: "boolean", labelFr: "Suspendre les nouvelles demandes de retrait", labelEn: "Pause new withdrawal requests" }),
  "withdrawals.autoApproveBelow": define({ group: "withdrawals", financial: true, schema: usd, fallback: "0.00", kind: "usd", labelFr: "Approuver automatiquement sous ce montant", labelEn: "Approve automatically below this amount", helpFr: "Zéro : chaque retrait est approuvé par une personne.", helpEn: "Zero: every withdrawal is approved by a person." }),
  "withdrawals.dualApprovalAbove": define({ group: "withdrawals", financial: true, schema: usd, fallback: "200.00", kind: "usd", labelFr: "Exiger deux personnes au-delà de ce montant", labelEn: "Require two people above this amount", helpFr: "Celui qui approuve ne peut pas transmettre le paiement.", helpEn: "Whoever approves cannot send the payment." }),
  "withdrawals.dailyCount": define({ group: "withdrawals", financial: true, schema: count, fallback: 2, kind: "number", labelFr: "Demandes par personne et par jour", labelEn: "Requests per person per day" }),
  "withdrawals.minAccountAgeDays": define({ group: "withdrawals", financial: true, public: true, schema: count, fallback: 7, kind: "number", labelFr: "Ancienneté minimale du compte (jours)", labelEn: "Minimum account age (days)" }),
  "withdrawals.methodCooldownHours": define({ group: "withdrawals", financial: true, public: true, schema: count, fallback: 48, kind: "number", labelFr: "Délai avant d'utiliser un nouveau moyen de retrait (heures)", labelEn: "Delay before using a new payout method (hours)", helpFr: "Laisse au titulaire le temps de réagir si son compte est détourné.", helpEn: "Gives the owner time to react if the account is hijacked." }),
  "withdrawals.passwordCooldownHours": define({ group: "withdrawals", financial: true, public: true, schema: count, fallback: 24, kind: "number", labelFr: "Blocage des retraits après un changement de mot de passe (heures)", labelEn: "Withdrawal lock after a password change (hours)" }),
  "withdrawals.identityAbove": define({ group: "withdrawals", financial: true, public: true, schema: usd, fallback: "500.00", kind: "usd", labelFr: "Cumul annuel au-delà duquel l'identité est exigée", labelEn: "Yearly total above which identity is required" }),
  "withdrawals.maxAttempts": define({ group: "withdrawals", financial: true, schema: count, fallback: 3, kind: "number", labelFr: "Tentatives de paiement avant restitution", labelEn: "Payment attempts before refund" }),
  "adjustments.soloLimit": define({ group: "withdrawals", financial: true, schema: usd, fallback: "5.00", kind: "usd", labelFr: "Ajustement qu'une personne peut approuver seule", labelEn: "Adjustment one person may approve alone" }),

  "referral.mode": define({ group: "referral", financial: true, public: true, schema: z.enum(["FIXED", "PERCENT"]), fallback: "PERCENT", kind: "choice", choices: ["FIXED", "PERCENT"], labelFr: "Forme du bonus", labelEn: "Bonus type" }),
  "referral.fixed": define({ group: "referral", financial: true, public: true, schema: usd, fallback: "0.50", kind: "usd", labelFr: "Bonus fixe par filleul qualifié", labelEn: "Fixed bonus per qualified referral" }),
  "referral.percentBps": define({ group: "referral", financial: true, public: true, schema: bps, fallback: 500, kind: "bps", labelFr: "Part des gains validés du filleul", labelEn: "Share of the referral's validated earnings", helpFr: "Prise sur la commission de Taskora, jamais sur les gains du filleul.", helpEn: "Taken from Taskora's commission, never from the referral's earnings." }),
  "referral.durationDays": define({ group: "referral", financial: true, public: true, schema: count, fallback: 180, kind: "number", labelFr: "Durée du bonus après l'inscription (jours)", labelEn: "Bonus duration after signup (days)" }),
  "referral.minEarned": define({ group: "referral", financial: true, public: true, schema: usd, fallback: "2.00", kind: "usd", labelFr: "Gains validés exigés du filleul", labelEn: "Validated earnings required from the referral" }),
  "referral.minMissions": define({ group: "referral", financial: true, public: true, schema: count, fallback: 3, kind: "number", labelFr: "Missions validées exigées du filleul", labelEn: "Validated missions required from the referral" }),
  "referral.maxReferrals": define({ group: "referral", financial: true, public: true, schema: count, fallback: 50, kind: "number", labelFr: "Filleuls récompensés au maximum", labelEn: "Maximum rewarded referrals" }),
  "referral.monthlyCap": define({ group: "referral", financial: true, public: true, schema: usd, fallback: "50.00", kind: "usd", labelFr: "Plafond mensuel par parrain", labelEn: "Monthly cap per referrer" }),
  "referral.countries": define({ group: "referral", financial: true, schema: z.array(z.string().regex(/^[A-Z]{2}$/)), fallback: [] as string[], kind: "countries", labelFr: "Pays éligibles (vide : tous)", labelEn: "Eligible countries (empty: all)" }),

  "fraud.reviewScore": define({ group: "fraud", financial: false, schema: z.number().int().min(1).max(100), fallback: 50, kind: "number", labelFr: "Score à partir duquel une vérification est demandée", labelEn: "Score from which a review is required" }),
  "fraud.blockScore": define({ group: "fraud", financial: false, schema: z.number().int().min(1).max(100), fallback: 80, kind: "number", labelFr: "Score à partir duquel le compte est limité", labelEn: "Score from which the account is limited", helpFr: "Le compte est limité, jamais banni : le bannissement reste une décision humaine.", helpEn: "The account is limited, never banned: a ban is always a human decision." }),
  "fraud.accountsPerDevice": define({ group: "fraud", financial: false, schema: count, fallback: 1, kind: "number", labelFr: "Comptes tolérés par appareil", labelEn: "Accounts allowed per device" }),
  "fraud.accountsPerIp": define({ group: "fraud", financial: false, schema: count, fallback: 4, kind: "number", labelFr: "Comptes tolérés par adresse IP", labelEn: "Accounts allowed per IP address", helpFr: "Une adresse est souvent partagée par tout un quartier sur réseau mobile.", helpEn: "Mobile networks often share one address across a neighbourhood." }),
  "fraud.minSecondsPerMinute": define({ group: "fraud", financial: false, schema: z.number().int().min(0).max(60), fallback: 12, kind: "number", labelFr: "Secondes minimales par minute annoncée", labelEn: "Minimum seconds per advertised minute" }),
  "fraud.dailyConversions": define({ group: "fraud", financial: false, schema: count, fallback: 60, kind: "number", labelFr: "Conversions quotidiennes jugées anormales", labelEn: "Daily conversions considered abnormal" }),

  "offers.staleHours": define({ group: "offers", financial: false, schema: count, fallback: 24, kind: "number", labelFr: "Retirer une mission non revue depuis (heures)", labelEn: "Remove a mission not seen for (hours)" }),
  "offers.clickValidityDays": define({ group: "offers", financial: false, schema: count, fallback: 45, kind: "number", labelFr: "Validité d'un démarrage de mission (jours)", labelEn: "Validity of a mission start (days)" }),
  "offers.notifyNew": define({ group: "offers", financial: false, schema: z.boolean(), fallback: true, kind: "boolean", labelFr: "Signaler les nouvelles micro-tâches", labelEn: "Announce new micro-tasks" }),

  "platform.maintenance": define({ group: "platform", financial: false, public: true, schema: z.boolean(), fallback: false, kind: "boolean", labelFr: "Mode maintenance", labelEn: "Maintenance mode" }),
  "platform.maintenanceFr": define({ group: "platform", financial: false, public: true, schema: z.string().max(400), fallback: "", kind: "text", labelFr: "Message de maintenance (français)", labelEn: "Maintenance message (French)" }),
  "platform.maintenanceEn": define({ group: "platform", financial: false, public: true, schema: z.string().max(400), fallback: "", kind: "text", labelFr: "Message de maintenance (anglais)", labelEn: "Maintenance message (English)" }),
  "platform.signupOpen": define({ group: "platform", financial: false, public: true, schema: z.boolean(), fallback: true, kind: "boolean", labelFr: "Inscriptions ouvertes", labelEn: "Signups open" }),
  "platform.statsMinimum": define({ group: "platform", financial: false, schema: count, fallback: 100, kind: "number", labelFr: "Membres nécessaires pour publier les statistiques", labelEn: "Members needed before publishing statistics", helpFr: "En dessous, la page d'accueil n'affiche aucun chiffre.", helpEn: "Below this, the home page shows no figures." }),
  "platform.legalName": define({ group: "platform", financial: false, public: true, schema: z.string().trim().max(160), fallback: "", kind: "text", labelFr: "Raison sociale de l'exploitant", labelEn: "Operator's legal name", helpFr: "Repris dans les conditions d'utilisation et la politique de confidentialité.", helpEn: "Shown in the terms of use and the privacy policy." }),
  "platform.legalAddress": define({ group: "platform", financial: false, public: true, schema: z.string().trim().max(300), fallback: "", kind: "text", labelFr: "Adresse de l'exploitant", labelEn: "Operator's address" }),
  "platform.legalRegistration": define({ group: "platform", financial: false, public: true, schema: z.string().trim().max(160), fallback: "", kind: "text", labelFr: "Numéro d'immatriculation", labelEn: "Registration number" }),
  "platform.contactEmail": define({ group: "platform", financial: false, public: true, schema: z.union([z.email(), z.literal("")]), fallback: "", kind: "text", labelFr: "Adresse de contact publique", labelEn: "Public contact address" }),

  "privacy.deletionGraceDays": define({ group: "privacy", financial: false, public: true, schema: count, fallback: 30, kind: "number", labelFr: "Délai avant suppression d'un compte (jours)", labelEn: "Delay before an account is deleted (days)" }),
  "privacy.logRetentionDays": define({ group: "privacy", financial: false, schema: count, fallback: 365, kind: "number", labelFr: "Conservation des journaux techniques (jours)", labelEn: "Technical log retention (days)" }),
  "privacy.webhookRetentionDays": define({ group: "privacy", financial: false, schema: count, fallback: 180, kind: "number", labelFr: "Conservation du contenu des notifications (jours)", labelEn: "Webhook payload retention (days)" }),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K] extends Definition<infer T> ? T : never;
export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export interface Settings {
  get<K extends SettingKey>(key: K): Promise<SettingValue<K>>;
  all(): Promise<Record<SettingKey, unknown>>;
  update(tx: AnyDatabase, values: Record<string, unknown>, actorId: string, reason: string): Promise<Array<{ key: SettingKey; before: unknown; after: unknown }>>;
  flag(key: string): Promise<boolean>;
  invalidate(): void;
}

/**
 * Lecture en cache pendant quinze secondes : assez pour soulager la base, assez
 * peu pour qu'une suspension des retraits prenne effet presque aussitôt sur
 * toutes les instances.
 */
export function createSettings(db: AnyDatabase): Settings {
  let cache: { values: Map<string, unknown>; flags: Map<string, boolean>; until: number } | null = null;

  async function load() {
    if (cache && cache.until > Date.now()) return cache;
    const [rows, flags] = await Promise.all([db.systemSetting.findMany(), db.featureFlag.findMany()]);
    cache = {
      values: new Map(rows.map((row) => [row.key, row.value])),
      flags: new Map(flags.map((flag) => [flag.key, flag.enabled])),
      until: Date.now() + 15_000,
    };
    return cache;
  }

  const resolve = (key: SettingKey, stored: unknown) => {
    const definition = SETTINGS[key] as Definition<unknown>;
    if (stored === undefined) return definition.fallback;
    const parsed = definition.schema.safeParse(stored);
    // Une valeur devenue invalide ne doit pas paralyser les paiements.
    return parsed.success ? parsed.data : definition.fallback;
  };

  return {
    async get<K extends SettingKey>(key: K) {
      return resolve(key, (await load()).values.get(key)) as SettingValue<K>;
    },
    async all() {
      const { values } = await load();
      return Object.fromEntries(SETTING_KEYS.map((key) => [key, resolve(key, values.get(key))])) as Record<SettingKey, unknown>;
    },
    async update(tx, values, actorId, reason) {
      const changes: Array<{ key: SettingKey; before: unknown; after: unknown }> = [];
      const current = await this.all();
      for (const [key, raw] of Object.entries(values)) {
        if (!(key in SETTINGS)) throw new DomainError("UNKNOWN_SETTING", `Réglage « ${key} » inconnu`);
        const known = key as SettingKey;
        const parsed = (SETTINGS[known] as Definition<unknown>).schema.safeParse(raw);
        if (!parsed.success) throw new DomainError("INVALID_SETTING", `Valeur refusée pour « ${key} »`, 422, { key });
        if (JSON.stringify(current[known]) === JSON.stringify(parsed.data)) continue;
        changes.push({ key: known, before: current[known], after: parsed.data });
      }
      const merged = { ...current, ...Object.fromEntries(changes.map((change) => [change.key, change.after])) };
      if (Number(merged["rewards.userBps"]) + Number(merged["rewards.reserveBps"]) > 10_000) {
        throw new DomainError("INVALID_SETTING", "Les parts dépassent 100 %", 422, { key: "rewards.reserveBps" });
      }
      for (const { key, before, after } of changes) {
        const value = after as Prisma.InputJsonValue;
        await tx.systemSetting.upsert({ where: { key }, create: { key, value, updatedBy: actorId }, update: { value, updatedBy: actorId } });
        await tx.settingHistory.create({ data: { key, before: before as Prisma.InputJsonValue, after: value, actorId, reason } });
      }
      cache = null;
      return changes;
    },
    async flag(key) {
      return (await load()).flags.get(key) ?? false;
    },
    invalidate() {
      cache = null;
    },
  };
}

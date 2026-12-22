/**
 * Schémas partagés entre l'API et les formulaires.
 *
 * Les messages sont des clés, pas des phrases : l'API ne connaît pas la langue
 * d'affichage, et l'interface traduit « validation.<clé> ».
 */
import { z } from "zod";
import {
  CATEGORY_CODES,
  CONTACT_TOPICS,
  DESTINATION_TYPES,
  LOCALES,
  NOTIFICATION_GROUPS,
  OFFER_SORTS,
  TICKET_CATEGORIES,
} from "@taskora/shared";

const trimmed = (min: number, max: number) => z.string().trim().min(min, min <= 1 ? "required" : "tooShort").max(max, "tooLong");

export const emailSchema = z.string().trim().toLowerCase().max(254, "tooLong").pipe(z.email("email"));
export const countryCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "country");
export const localeSchema = z.enum(LOCALES, "locale");
export const uuid = z.uuid("identifier");

/** Montant saisi en dollars, ramené à une forme « 12.50 ». Virgule acceptée. */
export const usdAmount = z
  .string()
  .trim()
  .transform((value) => value.replace(",", "."))
  .pipe(z.string().regex(/^\d{1,9}(\.\d{1,6})?$/, "amount"));

export const signedUsdAmount = z
  .string()
  .trim()
  .transform((value) => value.replace(",", "."))
  .pipe(z.string().regex(/^-?\d{1,9}(\.\d{1,6})?$/, "amount"));

/**
 * Longueur avant tout : douze caractères valent mieux qu'un symbole imposé. On
 * refuse seulement les suites triviales, que la longueur ne sauve pas.
 */
export const passwordSchema = z
  .string()
  .min(12, "passwordShort")
  .max(128, "tooLong")
  .refine((value) => new Set(value).size >= 5, "passwordWeak")
  .refine((value) => !/^(?:0?123456789\d*|azertyuiop.*|qwertyuiop.*|motdepasse.*|password.*)$/i.test(value), "passwordWeak");

// --- Authentification -------------------------------------------------------

export const registerSchema = z.object({
  firstName: trimmed(1, 80),
  lastName: trimmed(1, 80),
  email: emailSchema,
  password: passwordSchema,
  country: countryCode,
  locale: localeSchema,
  birthDate: z.iso.date("date"),
  timezone: z.string().trim().max(64).optional(),
  referralCode: z.string().trim().toUpperCase().max(16).optional().or(z.literal("").transform(() => undefined)),
  acceptTerms: z.literal(true, "consent"),
  acceptPrivacy: z.literal(true, "consent"),
  captchaToken: z.string().max(4096).optional(),
  // Champ piège : invisible à l'écran, rempli seulement par un robot.
  website: z.string().max(200).optional(),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "required").max(128, "tooLong"),
  captchaToken: z.string().max(4096).optional(),
});
export type LoginInput = z.input<typeof loginSchema>;

export const mfaChallengeSchema = z.object({
  challenge: z.string().min(20).max(200),
  code: z.string().trim().min(6, "code").max(20, "code"),
});

export const emailOnlySchema = z.object({ email: emailSchema, captchaToken: z.string().max(4096).optional() });
export const tokenSchema = z.object({ token: z.string().trim().min(20, "token").max(200, "token") });
export const resetPasswordSchema = tokenSchema.extend({ password: passwordSchema });
export const changePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  password: passwordSchema,
  // Premier mot de passe d'un compte Google : code envoyé par e-mail, ou de double authentification.
  code: z.string().trim().max(20).optional(),
});
export const passwordCodeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "code") });
export const mfaCodeSchema = z.object({ code: z.string().trim().min(6, "code").max(20, "code") });
export const mfaEnableSchema = mfaCodeSchema.extend({ password: z.string().max(128).optional(), emailCode: z.string().trim().max(20).optional() });
export const reauthSchema = z.object({ password: z.string().max(128).optional(), code: z.string().trim().max(20).optional() });
export const googleCompleteSchema = z.object({
  ticket: z.string().min(20).max(200),
  country: countryCode,
  birthDate: z.iso.date("date"),
  locale: localeSchema,
  referralCode: z.string().trim().toUpperCase().max(16).optional(),
  acceptTerms: z.literal(true, "consent"),
  acceptPrivacy: z.literal(true, "consent"),
});

// --- Compte -----------------------------------------------------------------

export const updateProfileSchema = z
  .object({
    firstName: trimmed(1, 80),
    lastName: trimmed(1, 80),
    locale: localeSchema,
    timezone: z.string().trim().min(1).max(64),
    phone: z
      .string()
      .trim()
      .transform((value) => value.replace(/[\s.()-]/g, ""))
      .pipe(z.string().regex(/^(\+\d{8,15})?$/, "phone")),
  })
  .partial();

export const changeCountrySchema = z.object({ country: countryCode, reason: trimmed(10, 500) });
export const changeEmailSchema = z.object({ email: emailSchema, password: z.string().max(128).optional(), code: z.string().trim().max(20).optional() });
export const phoneOtpSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "code") });

export const notificationPreferencesSchema = z.object({
  preferences: z
    .array(
      z.object({
        group: z.enum(NOTIFICATION_GROUPS),
        inApp: z.boolean(),
        email: z.boolean(),
        push: z.boolean(),
      }),
    )
    .max(NOTIFICATION_GROUPS.length),
});

export const notificationsQuery = z.object({
  page: z.coerce.number().int().min(1).max(5000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
  unread: z.stringbool().optional(),
});

export const pushRemoveSchema = z.object({ endpoint: z.url().max(1000) });

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine((value) => value.startsWith("https://"), "url"),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

// --- Pagination et périodes -------------------------------------------------

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(5000).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});

export const periodQuery = z
  .object({
    range: z.enum(["today", "7d", "30d", "90d", "365d", "custom"]).default("30d"),
    from: z.iso.date("date").optional(),
    to: z.iso.date("date").optional(),
  })
  .refine((value) => value.range !== "custom" || (value.from && value.to), { message: "period", path: ["from"] })
  .refine((value) => !value.from || !value.to || value.from <= value.to, { message: "period", path: ["to"] });
export type PeriodInput = z.output<typeof periodQuery>;

// --- Missions ---------------------------------------------------------------

const csv = <T extends z.ZodType<string, string>>(item: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((value) => (Array.isArray(value) ? value : value.split(",")).map((part) => part.trim()).filter(Boolean))
    .pipe(z.array(item).max(20));

export const offersQuery = pageQuery.extend({
  q: z.string().trim().max(120).optional(),
  category: csv(z.enum(CATEGORY_CODES)).optional(),
  partner: csv(z.string().max(60)).optional(),
  minReward: usdAmount.optional(),
  maxReward: usdAmount.optional(),
  maxMinutes: z.coerce.number().int().min(1).max(10_000).optional(),
  device: z.enum(["android", "ios", "desktop"]).optional(),
  sort: z.enum(OFFER_SORTS).default("recommended"),
});

// Plusieurs statuts séparés par des virgules : l'onglet « En cours » du
// catalogue regroupe les missions commencées, envoyées et en attente.
export const historyQuery = pageQuery.extend({
  status: csv(z.enum(["STARTED", "SUBMITTED", "PENDING", "COMPLETED", "REJECTED", "CANCELLED", "DISPUTED", "EXPIRED"])).optional(),
});

export const personalOfferSchema = z.object({
  partner: z.string().trim().regex(/^[a-z0-9-]{2,40}$/, "identifier"),
  externalId: z.string().trim().min(1).max(200),
});

export const submissionSchema = z.object({
  clickId: uuid,
  answers: z.record(z.string().max(60), z.union([z.string().max(5000), z.array(z.string().max(500)).max(50), z.boolean()])),
  fileIds: z.array(uuid).max(5).default([]),
});

export const disputeSchema = z
  .object({
    subject: z.enum(["CONVERSION", "SUBMISSION", "WITHDRAWAL", "ACCOUNT"]),
    conversionId: uuid.optional(),
    submissionId: uuid.optional(),
    withdrawalId: uuid.optional(),
    message: trimmed(20, 3000),
    fileIds: z.array(uuid).max(5).default([]),
  })
  .refine(
    (value) =>
      value.subject === "ACCOUNT" ||
      (value.subject === "CONVERSION" && value.conversionId) ||
      (value.subject === "SUBMISSION" && value.submissionId) ||
      (value.subject === "WITHDRAWAL" && value.withdrawalId),
    { message: "required", path: ["subject"] },
  );

// --- Portefeuille et retraits -----------------------------------------------

export const transactionsQuery = pageQuery.extend({
  type: csv(z.string().max(40)).optional(),
  status: z.enum(["pending", "available", "locked"]).optional(),
  from: z.iso.date("date").optional(),
  to: z.iso.date("date").optional(),
  min: usdAmount.optional(),
  max: usdAmount.optional(),
  reference: z.string().trim().max(60).optional(),
});

export const withdrawalMethodSchema = z.object({
  channelCode: z.string().trim().min(2).max(40),
  holderName: trimmed(2, 120),
  destination: trimmed(5, 254),
  label: z.string().trim().max(60).optional(),
  isPrimary: z.boolean().default(false),
  password: z.string().max(128).optional(),
  code: z.string().trim().max(20).optional(),
});

export const updateWithdrawalMethodSchema = z.object({
  label: z.string().trim().max(60).optional(),
  isPrimary: z.boolean().optional(),
});

export const withdrawalQuoteSchema = z.object({ methodId: uuid, amount: usdAmount });

export const withdrawalRequestSchema = z.object({
  methodId: uuid,
  amount: usdAmount,
  // Produite par le navigateur : un double clic renvoie la même demande.
  clientKey: z.string().trim().min(8).max(80),
  code: z.string().trim().max(20).optional(),
});

// --- Assistance -------------------------------------------------------------

export const ticketSchema = z.object({
  category: z.enum(TICKET_CATEGORIES),
  subject: trimmed(5, 150),
  message: trimmed(20, 5000),
  conversionId: uuid.optional(),
  withdrawalId: uuid.optional(),
  fileIds: z.array(uuid).max(5).default([]),
});

export const ticketMessageSchema = z.object({
  message: trimmed(1, 5000),
  fileIds: z.array(uuid).max(5).default([]),
});

export const contactSchema = z.object({
  name: trimmed(2, 120),
  email: emailSchema,
  topic: z.enum(CONTACT_TOPICS),
  message: trimmed(20, 5000),
  captchaToken: z.string().max(4096).optional(),
  website: z.string().max(200).optional(),
});

export const testimonialSchema = z.object({ body: trimmed(30, 600), displayName: trimmed(2, 60) });

// --- Administration ---------------------------------------------------------

const reason = trimmed(5, 1000);
const bps = z.coerce.number().int().min(0).max(10_000);
const isoDateTime = z.iso.datetime({ offset: true, message: "date" });

export const adminUsersQuery = pageQuery.extend({
  q: z.string().trim().max(120).optional(),
  status: z.enum(["PENDING", "ACTIVE", "LIMITED", "SUSPENDED", "BANNED", "DELETED"]).optional(),
  country: countryCode.optional(),
  risk: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  role: z.string().max(40).optional(),
});

export const userStatusSchema = z.object({
  status: z.enum(["ACTIVE", "LIMITED", "SUSPENDED", "BANNED"]),
  reason,
  until: isoDateTime.optional(),
});

export const noteSchema = z.object({ body: trimmed(2, 3000) });
export const rolesSchema = z.object({ roles: z.array(z.string().max(40)).min(1).max(10) });
export const roleDefinitionSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z_]{2,30}$/, "identifier"),
  nameFr: trimmed(2, 60),
  nameEn: trimmed(2, 60),
  description: z.string().trim().max(300).optional(),
  permissions: z.array(z.string().max(60)).max(100),
});
export const verificationDecisionSchema = z.object({
  type: z.enum(["PHONE", "IDENTITY", "ACCOUNT"]),
  status: z.enum(["APPROVED", "REJECTED", "PENDING"]),
  reason,
  provider: z.string().trim().max(60).optional(),
  providerRef: z.string().trim().max(120).optional(),
});

export const partnerSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]{2,40}$/, "identifier"),
  adapter: z.string().trim().min(2).max(40),
  name: trimmed(2, 80),
  description: z.string().trim().max(600).optional(),
  logoUrl: z.union([z.url(), z.literal("")]).optional(),
  websiteUrl: z.union([z.url(), z.literal("")]).optional(),
  syncIntervalMinutes: z.coerce.number().int().min(10).max(10_080).default(60),
  holdDays: z.coerce.number().int().min(0).max(120).default(7),
  allCountries: z.boolean().default(false),
  countries: z.array(countryCode).max(250).default([]),
  categories: z.array(z.enum(CATEGORY_CODES)).max(6).default([]),
  // Adresse isolée ou plage CIDR, en IPv4 comme en IPv6 (CDC 7.5).
  allowedIps: z.array(z.string().trim().pipe(z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()], { error: "ipAddress" }))).max(50).default([]),
  settings: z.record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean()])).default({}),
});
export const partnerUpdateSchema = partnerSchema.omit({ slug: true, adapter: true }).partial();
export const partnerCredentialsSchema = z.object({ credentials: z.record(z.string().max(60), z.string().trim().min(1).max(2000)) });
export const partnerStatusSchema = z.object({ status: z.enum(["DRAFT", "TESTING", "ACTIVE", "PAUSED", "DISABLED"]), reason });
export const partnerComplianceSchema = z.object({
  items: z.record(z.string().max(40), z.object({ confirmed: z.boolean(), note: z.string().trim().max(500).default("") })),
});

export const offerUpdateSchema = z.object({
  status: z.enum(["ACTIVE", "PAUSED"]).optional(),
  featured: z.boolean().optional(),
  categoryCode: z.enum(CATEGORY_CODES).optional(),
});

export const taskFieldSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "identifier"),
  type: z.enum(["text", "textarea", "number", "url", "select", "multiselect", "checkbox"]),
  labelFr: trimmed(1, 300),
  labelEn: trimmed(1, 300),
  required: z.boolean().default(true),
  options: z.array(trimmed(1, 200)).max(30).default([]),
});
export type TaskField = z.output<typeof taskFieldSchema>;

export const manualTaskSchema = z
  .object({
    titleFr: trimmed(5, 120),
    titleEn: trimmed(5, 120),
    descriptionFr: trimmed(20, 3000),
    descriptionEn: trimmed(20, 3000),
    instructionsFr: trimmed(20, 10_000),
    instructionsEn: trimmed(20, 10_000),
    requirements: z.string().trim().max(2000).optional(),
    reward: usdAmount,
    estimatedMinutes: z.coerce.number().int().min(1).max(1440),
    maxPlaces: z.coerce.number().int().min(1).max(100_000),
    countries: z.array(countryCode).max(250).default([]),
    expiresAt: isoDateTime,
    validation: z.enum(["MANUAL", "AUTOMATIC"]).default("MANUAL"),
    expected: z.record(z.string(), z.union([z.string(), z.array(z.string()), z.boolean()])).optional(),
    proofRequired: z.boolean().default(false),
    reviewHours: z.coerce.number().int().min(1).max(720).default(72),
    fields: z.array(taskFieldSchema).min(1).max(30),
    publish: z.boolean().default(false),
  })
  .refine((value) => value.validation === "MANUAL" || Object.keys(value.expected ?? {}).length > 0, {
    message: "expectedAnswers",
    path: ["expected"],
  })
  .refine((value) => new Set(value.fields.map((field) => field.id)).size === value.fields.length, {
    message: "duplicate",
    path: ["fields"],
  });

export const submissionReviewSchema = z
  .object({ decision: z.enum(["APPROVED", "REJECTED"]), reason: z.string().trim().max(1000).optional() })
  .refine((value) => value.decision === "APPROVED" || (value.reason?.length ?? 0) >= 5, { message: "required", path: ["reason"] });

export const conversionDecisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT", "REVERSE", "HOLD"]), reason });
export const disputeDecisionSchema = z.object({ decision: z.enum(["UNDER_REVIEW", "ACCEPTED", "REJECTED"]), resolution: reason, compensation: usdAmount.optional() });

export const adjustmentSchema = z.object({ userId: uuid, amount: signedUsdAmount, reason: trimmed(10, 1000) });
export const decisionSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(1000).optional() });

export const withdrawalReviewSchema = z
  .object({ decision: z.enum(["APPROVE", "REJECT"]), reason: z.string().trim().max(1000).optional() })
  .refine((value) => value.decision === "APPROVE" || (value.reason?.length ?? 0) >= 5, { message: "required", path: ["reason"] });
export const manualPaymentSchema = z.object({
  outcome: z.enum(["SUCCEEDED", "FAILED"]),
  providerRef: z.string().trim().max(120).optional(),
  cost: usdAmount.default("0"),
  note: z.string().trim().max(1000).optional(),
  proofFileId: uuid.optional(),
});

export const settlementSchema = z.object({
  partnerId: uuid,
  periodStart: z.iso.date("date"),
  periodEnd: z.iso.date("date"),
  received: usdAmount,
  expected: usdAmount,
  reference: trimmed(2, 120),
  receivedAt: z.iso.date("date"),
  note: z.string().trim().max(1000).optional(),
});
export const treasurySchema = z.object({
  kind: z.enum(["CAPITAL_IN", "CAPITAL_OUT", "PAYOUT_COST"]),
  amount: usdAmount,
  reason,
  reference: trimmed(2, 120),
});

export const rewardRuleSchema = z
  .object({
    label: trimmed(2, 120),
    partnerId: uuid.nullish(),
    categoryCode: z.enum(CATEGORY_CODES).nullish(),
    offerId: uuid.nullish(),
    userBps: bps,
    reserveBps: bps,
    fixedUser: usdAmount.nullish(),
    minUser: usdAmount.nullish(),
    maxUser: usdAmount.nullish(),
    startsAt: isoDateTime.nullish(),
    endsAt: isoDateTime.nullish(),
    active: z.boolean().default(true),
    reason,
  })
  .refine((value) => value.userBps + value.reserveBps <= 10_000, { message: "shares", path: ["reserveBps"] });

export const campaignSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,40}$/, "identifier"),
    nameFr: trimmed(2, 120),
    nameEn: trimmed(2, 120),
    bonusBps: bps.default(0),
    bonus: usdAmount.default("0"),
    categories: z.array(z.enum(CATEGORY_CODES)).default([]),
    partnerIds: z.array(uuid).default([]),
    countries: z.array(countryCode).default([]),
    budget: usdAmount,
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    active: z.boolean().default(false),
  })
  .refine((value) => value.startsAt < value.endsAt, { message: "period", path: ["endsAt"] });

export const payoutChannelSchema = z
  .object({
    nameFr: trimmed(2, 80),
    nameEn: trimmed(2, 80),
    provider: z.string().trim().min(2).max(40),
    mode: z.enum(["AUTOMATIC", "MANUAL"]),
    countries: z.array(countryCode).max(250),
    min: usdAmount,
    max: usdAmount,
    dailyMax: usdAmount,
    monthlyMax: usdAmount,
    feeFixed: usdAmount,
    feeBps: bps,
    fxMarginBps: bps,
    etaHours: z.coerce.number().int().min(1).max(720),
    requiredLevel: z.coerce.number().int().min(1).max(4),
    enabled: z.boolean(),
    operationalConfirmed: z.boolean(),
    noteFr: z.string().trim().max(500).nullish(),
    noteEn: z.string().trim().max(500).nullish(),
    reason,
  })
  .partial()
  .extend({ reason });

export const payoutChannelCreateSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,40}$/, "identifier"),
  destinationType: z.enum(DESTINATION_TYPES),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3,5}$/, "currency"),
  network: z.string().trim().max(40).optional(),
  nameFr: trimmed(2, 80),
  nameEn: trimmed(2, 80),
  provider: z.string().trim().min(2).max(40),
  countries: z.array(countryCode).max(250),
});

export const exchangeRateSchema = z.object({
  quote: z.string().trim().toUpperCase().regex(/^[A-Z]{3,5}$/, "currency"),
  rate: z.string().trim().transform((value) => value.replace(",", ".")).pipe(z.string().regex(/^\d{1,12}(\.\d{1,10})?$/, "amount")),
  reason,
});

export const blockedEntitySchema = z.object({
  type: z.enum(["IP", "EMAIL_DOMAIN", "EMAIL", "DEVICE", "DESTINATION", "COUNTRY"]),
  value: trimmed(2, 254),
  reason,
  expiresAt: isoDateTime.optional(),
});
export const fraudDecisionSchema = z.object({ status: z.enum(["REVIEWING", "CONFIRMED", "DISMISSED"]), resolution: z.string().trim().max(1000).optional() });

export const faqSchema = z.object({
  topic: trimmed(2, 40),
  questionFr: trimmed(5, 300),
  questionEn: trimmed(5, 300),
  answerFr: trimmed(5, 5000),
  answerEn: trimmed(5, 5000),
  published: z.boolean().default(true),
  featured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(10_000).default(0),
});
export const contentPageSchema = z.object({
  title: trimmed(2, 160),
  summary: trimmed(2, 300),
  body: trimmed(20, 100_000),
});
export const incidentSchema = z.object({
  component: z.enum(["web", "api", "missions", "rewards", "withdrawals", "notifications"]),
  severity: z.enum(["MAINTENANCE", "DEGRADED", "OUTAGE"]),
  titleFr: trimmed(3, 160),
  titleEn: trimmed(3, 160),
  bodyFr: trimmed(3, 3000),
  bodyEn: trimmed(3, 3000),
  resolved: z.boolean().default(false),
});

export const settingsUpdateSchema = z.object({ values: z.record(z.string().max(80), z.unknown()), reason });
export const flagSchema = z.object({ enabled: z.boolean() });
export const countryUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  signupAllowed: z.boolean().optional(),
  minAge: z.coerce.number().int().min(16).max(25).optional(),
  notes: z.string().trim().max(500).nullish(),
});
export const categoryUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(100).optional(),
});

export const adminTicketSchema = z.object({
  status: z.enum(["OPEN", "WAITING_USER", "WAITING_AGENT", "RESOLVED", "CLOSED"]).optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  agentId: uuid.nullish(),
  escalate: z.boolean().optional(),
});
export const adminReplySchema = ticketMessageSchema.extend({ internal: z.boolean().default(false) });

// --- Filtres des listes de l'administration ---------------------------------

const search = z.string().trim().max(120).optional();
const flag = z.stringbool().optional();

export const adminOffersQuery = pageQuery.extend({ q: search, status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "EXPIRED", "UNAVAILABLE"]).optional(), partnerId: uuid.optional(), category: z.enum(CATEGORY_CODES).optional() });
export const adminSubmissionsQuery = pageQuery.extend({ status: z.enum(["SUBMITTED", "APPROVED", "REJECTED", "CONTESTED"]).optional(), taskId: uuid.optional() });
export const adminConversionsQuery = pageQuery.extend({ q: search, status: z.enum(["PENDING", "APPROVED", "REJECTED", "REVERSED"]).optional(), partnerId: uuid.optional(), review: flag });
export const adminWithdrawalsQuery = pageQuery.extend({
  q: search,
  status: z.enum(["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING", "PAID", "FAILED", "REJECTED", "CANCELLED"]).optional(),
  channel: z.string().trim().max(40).optional(),
  payment: z.enum(["CREATED", "SENT", "UNKNOWN", "SUCCEEDED", "FAILED"]).optional(),
});
export const adminAdjustmentsQuery = pageQuery.extend({ status: z.enum(["PENDING_APPROVAL", "APPROVED", "REJECTED"]).optional() });
export const adminLedgerQuery = pageQuery.extend({ q: search, type: z.string().trim().max(40).optional() });
export const adminFraudQuery = pageQuery.extend({ status: z.enum(["OPEN", "REVIEWING", "CONFIRMED", "DISMISSED"]).optional(), level: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional() });
export const adminTicketsQuery = pageQuery.extend({ q: search, status: z.enum(["OPEN", "WAITING_USER", "WAITING_AGENT", "RESOLVED", "CLOSED"]).optional(), category: z.enum(TICKET_CATEGORIES).optional(), agentId: uuid.optional() });
export const adminDisputesQuery = pageQuery.extend({ status: z.enum(["OPEN", "UNDER_REVIEW", "ACCEPTED", "REJECTED"]).optional() });
export const adminAuditQuery = pageQuery.extend({ entity: z.string().trim().max(60).optional(), entityId: z.string().trim().max(60).optional(), actorId: uuid.optional(), action: z.string().trim().max(60).optional() });
export const adminAccessQuery = pageQuery.extend({ actorId: uuid.optional() });
export const adminWebhooksQuery = pageQuery.extend({ status: z.enum(["RECEIVED", "PROCESSING", "PROCESSED", "IGNORED", "REJECTED", "FAILED"]).optional(), source: z.enum(["PARTNER", "PAYMENT", "KYC"]).optional() });
export const reportQuery = z.object({
  kind: z.enum(["finance", "partners", "missions", "users", "withdrawals", "ledger"]),
  period: z.string().trim().regex(/^(\d{4}-\d{2}|\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2})$/, "period"),
  format: z.enum(["csv", "xlsx", "pdf"]).default("csv"),
});
export const jobRunSchema = z.object({ force: z.boolean().default(false) });

export { z };

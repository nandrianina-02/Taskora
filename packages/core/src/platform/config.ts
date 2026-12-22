import { fileURLToPath } from "node:url";
import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined || value === "" ? fallback : ["1", "true", "yes", "oui"].includes(value.toLowerCase())));
const optional = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === "" ? undefined : value.trim()));

const schema = z
  .object({
    APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
    DATABASE_URL: z.string().min(10),
    DATABASE_POOL: z.coerce.number().int().min(2).max(100).default(10),
    REDIS_URL: optional,
    WEB_URL: z.url().default("http://localhost:3000"),
    API_URL: z.url().default("http://localhost:4000"),
    API_PORT: z.coerce.number().int().default(4000),
    // « :: » écoute aussi en IPv6 : certains réseaux privés d'hébergeurs
    // (Railway) ne joignent les services qu'ainsi.
    API_HOST: z.string().default("0.0.0.0"),
    ALLOWED_ORIGINS: optional,
    // Nombre de répartiteurs de confiance devant l'API, pour lire la vraie adresse IP.
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    HASH_SECRET: z.string().min(32),
    // « id:clé base64 », la première sert à chiffrer, les suivantes à relire l'ancien.
    ENCRYPTION_KEYS: z.string().min(40),
    INTERNAL_TOKEN: optional,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    TURNSTILE_SITE_KEY: optional,
    TURNSTILE_SECRET_KEY: optional,
    SMTP_URL: optional,
    // Envoi par l'API HTTPS de Brevo ; prioritaire sur SMTP_URL quand les deux sont donnés.
    BREVO_API_KEY: optional,
    // Envoi par l'API Gmail, depuis le compte Gmail de l'exploitant : la seule voie gratuite
    // qui arrive en boîte de réception sans nom de domaine. Prioritaire sur Brevo et SMTP.
    GMAIL_CLIENT_ID: optional,
    GMAIL_CLIENT_SECRET: optional,
    GMAIL_REFRESH_TOKEN: optional,
    MAIL_FROM: z.string().default("Taskora <ne-pas-repondre@localhost>"),
    SUPPORT_EMAIL: optional,
    ALERT_EMAIL: optional,
    R2_ACCOUNT_ID: optional,
    R2_ACCESS_KEY_ID: optional,
    R2_SECRET_ACCESS_KEY: optional,
    R2_BUCKET: optional,
    // Tout stockage compatible S3 (bucket Railway, MinIO…) : son adresse remplace
    // celle déduite de R2_ACCOUNT_ID ; les clés restent celles des variables R2_*.
    S3_ENDPOINT: z.union([z.url(), z.literal("")]).optional(),
    S3_REGION: z.string().default("auto"),
    S3_FORCE_PATH_STYLE: z.enum(["true", "false"]).default("false"),
    LOCAL_STORAGE_DIR: z.string().default(".local/files"),
    // Sauvegarde quotidienne par les workers, là où aucune tâche système ne
    // peut tourner (Railway) ; voir platform/backup.ts.
    BACKUP_IN_WORKERS: bool(false),
    BACKUP_R2_BUCKET: optional,
    BACKUP_R2_ACCESS_KEY_ID: optional,
    BACKUP_R2_SECRET_ACCESS_KEY: optional,
    BACKUP_R2_KEEP_DAYS: z.coerce.number().int().min(1).max(3650).default(14),
    VAPID_PUBLIC_KEY: optional,
    VAPID_PRIVATE_KEY: optional,
    SENTRY_DSN: optional,
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "silent"]).default("info"),
    GEO_HEADER: z.string().default("cf-ipcountry"),
    IP_REPUTATION_URL: optional,
    IP_REPUTATION_KEY: optional,
    FX_URL: z.string().default("https://open.er-api.com/v6/latest/USD"),
    SMS_WEBHOOK_URL: optional,
    SMS_WEBHOOK_TOKEN: optional,
    KYC_PROVIDER: optional,
    KYC_START_URL: optional,
    KYC_WEBHOOK_SECRET: optional,
    PAYPAL_CLIENT_ID: optional,
    PAYPAL_CLIENT_SECRET: optional,
    PAYPAL_WEBHOOK_ID: optional,
    PAYPAL_LIVE: bool(false),
    AIRTEL_CLIENT_ID: optional,
    AIRTEL_CLIENT_SECRET: optional,
    AIRTEL_PIN: optional,
    AIRTEL_PUBLIC_KEY: optional,
    AIRTEL_LIVE: bool(false),
    AIRTEL_CONFIRMED: bool(false),
    COOKIE_SECURE: optional,
    INLINE_JOBS: optional,
  })
  .superRefine((env, context) => {
    const gmail = [env.GMAIL_CLIENT_ID, env.GMAIL_CLIENT_SECRET, env.GMAIL_REFRESH_TOKEN].filter(Boolean).length;
    if (gmail > 0 && gmail < 3) context.addIssue({ code: "custom", path: ["GMAIL_REFRESH_TOKEN"], message: "GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET et GMAIL_REFRESH_TOKEN vont ensemble" });
    if (env.BACKUP_IN_WORKERS && !env.BACKUP_R2_BUCKET) context.addIssue({ code: "custom", path: ["BACKUP_R2_BUCKET"], message: "Une sauvegarde qui reste sur le disque du conteneur disparaît avec lui" });
    const strict = env.APP_ENV === "production" || env.APP_ENV === "staging";
    if (!strict) return;
    const issue = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    if (!env.REDIS_URL) issue("REDIS_URL", "Redis est obligatoire hors développement");
    if (!env.WEB_URL.startsWith("https://")) issue("WEB_URL", "HTTPS est obligatoire (CDC 21)");
    if (!env.API_URL.startsWith("https://")) issue("API_URL", "HTTPS est obligatoire (CDC 21)");
    if (!env.SMTP_URL && !env.BREVO_API_KEY && !env.GMAIL_REFRESH_TOKEN) issue("SMTP_URL", "Sans messagerie (SMTP_URL, BREVO_API_KEY ou GMAIL_REFRESH_TOKEN), aucun compte ne peut être vérifié");
    if (env.APP_ENV === "production") {
      if (!env.R2_BUCKET) issue("R2_BUCKET", "Le stockage R2 est requis en production");
      if (!env.TURNSTILE_SECRET_KEY) issue("TURNSTILE_SECRET_KEY", "La protection contre les robots est requise en production");
      if (!env.INTERNAL_TOKEN) issue("INTERNAL_TOKEN", "Protège /metrics");
    }
  });

export type Env = z.output<typeof schema>;

export interface Config extends Env {
  isProduction: boolean;
  isStrict: boolean;
  /** Tâches exécutées dans le processus de l'API, sans Redis. Développement seulement. */
  inlineJobs: boolean;
  cookieSecure: boolean;
  origins: string[];
  sandbox: boolean;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  if (source === process.env && process.env.APP_ENV !== "test") {
    try {
      process.loadEnvFile(fileURLToPath(new URL("../../../../.env", import.meta.url)));
    } catch {
      // En production, les variables viennent de l'hébergeur.
    }
  }
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")} : ${issue.message}`);
    throw new Error(`Configuration invalide :\n${lines.join("\n")}\nVoir .env.example et docs/architecture/installation.md`);
  }
  const env = parsed.data;
  const isStrict = env.APP_ENV === "production" || env.APP_ENV === "staging";
  return {
    ...env,
    isProduction: env.APP_ENV === "production",
    isStrict,
    inlineJobs: !isStrict && (env.INLINE_JOBS !== undefined || !env.REDIS_URL),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : env.WEB_URL.startsWith("https://"),
    origins: [new URL(env.WEB_URL).origin, ...(env.ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean)],
    // Une conversion ou un paiement factices n'ont pas leur place en production (CDC 32).
    sandbox: env.APP_ENV !== "production",
  };
}

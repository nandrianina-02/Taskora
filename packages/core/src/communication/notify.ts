import { HttpError, MANDATORY_GROUPS, NOTIFICATION_TYPES, asLocale, type NotificationType } from "@taskora/shared";
import { createTransport, type Transporter } from "nodemailer";
import { sendNotification } from "web-push";
import { toJson, type Context } from "../platform/context.js";
import { isUniqueViolation } from "../platform/errors.js";
import { EMAIL_TEMPLATES, renderEmail, type EmailTemplate } from "./emails.js";

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  params: Record<string, string | number>;
  /** Chemin de l'application, sans préfixe de langue. */
  link?: string;
  /** Une tâche rejouée ne notifie pas deux fois. */
  dedupeKey?: string;
}

/**
 * Crée la notification interne puis prépare l'e-mail et le push selon les
 * préférences. Appelée après la transaction métier : une messagerie en panne
 * ne doit jamais annuler un crédit.
 */
export async function notify(ctx: Context, input: NotifyInput): Promise<void> {
  try {
    const group = NOTIFICATION_TYPES[input.type];
    const account = await ctx.db.user.findUnique({
      where: { id: input.userId },
      select: { email: true, locale: true, status: true, emailVerifiedAt: true, notificationPrefs: { where: { group } } },
    });
    if (!account || account.status === "DELETED") return;
    const preference = account.notificationPrefs[0] ?? { inApp: true, email: true, push: false };
    const mandatory = MANDATORY_GROUPS.includes(group);

    if (mandatory || preference.inApp) {
      try {
        await ctx.db.notification.create({ data: { userId: input.userId, type: input.type, params: toJson(input.params), link: input.link, dedupeKey: input.dedupeKey } });
      } catch (error) {
        if (isUniqueViolation(error)) return;
        throw error;
      }
    }
    if (input.type in EMAIL_TEMPLATES && account.emailVerifiedAt && (mandatory || preference.email)) {
      await queueEmail(ctx, { userId: input.userId, to: account.email, locale: account.locale, template: input.type as EmailTemplate, params: input.params, link: input.link });
    }
    if (preference.push && ctx.config.VAPID_PRIVATE_KEY) {
      await ctx.queue.add("notifications", "notifications.push", { userId: input.userId, type: input.type, params: input.params, link: input.link });
    }
  } catch (error) {
    ctx.logger.error({ err: error, type: input.type, userId: input.userId }, "Notification non émise");
  }
}

export async function queueEmail(
  ctx: Context,
  input: { userId?: string; to: string; locale: string; template: EmailTemplate; params: Record<string, string | number>; link?: string },
): Promise<void> {
  const locale = asLocale(input.locale);
  const { subject } = renderEmail(ctx.config.WEB_URL, input.template, locale, input.params, input.link);
  const log = await ctx.db.emailLog.create({ data: { userId: input.userId, recipient: input.to, template: input.template, locale, subject } });
  // Les paramètres (dont un éventuel lien à usage unique) ne vont pas en base.
  await ctx.queue.add("notifications", "notifications.email", { emailLogId: log.id, params: input.params, link: input.link });
}

let transporter: Transporter | null = null;

/** Derniers messages émis sans serveur SMTP : lus par les tests et en développement. */
export const outbox: Array<{ to: string; template: string; subject: string; text: string }> = [];

export async function sendEmail(ctx: Context, emailLogId: string, params: Record<string, unknown>, link?: string): Promise<void> {
  const log = await ctx.db.emailLog.findUnique({ where: { id: emailLogId } });
  if (!log || log.status === "SENT") return;
  const { subject, html, text } = renderEmail(ctx.config.WEB_URL, log.template as EmailTemplate, asLocale(log.locale), params as Record<string, string | number>, link);
  try {
    let messageId: string | undefined;
    if (ctx.config.GMAIL_REFRESH_TOKEN) {
      messageId = await sendWithGmail(ctx, { to: log.recipient, subject, html, text });
    } else if (ctx.config.BREVO_API_KEY) {
      messageId = await sendWithBrevo(ctx, ctx.config.BREVO_API_KEY, { to: log.recipient, subject, html, text });
    } else if (ctx.config.SMTP_URL) {
      transporter ??= createTransport(ctx.config.SMTP_URL, { pool: true, maxConnections: 3 } as never);
      const info = (await transporter.sendMail({ from: ctx.config.MAIL_FROM, to: log.recipient, replyTo: ctx.config.SUPPORT_EMAIL, subject, html, text })) as { messageId?: string };
      messageId = info.messageId;
    } else {
      outbox.push({ to: log.recipient, template: log.template, subject, text });
      if (outbox.length > 200) outbox.shift();
      ctx.logger.info({ to: log.recipient, subject }, `E-mail non envoyé (aucune messagerie configurée)\n${text}`);
    }
    await ctx.db.emailLog.update({ where: { id: log.id }, data: { status: "SENT", messageId, sentAt: ctx.now(), attempts: { increment: 1 }, error: null } });
    // Sans cette trace, un envoi accepté puis perdu en route ne se distingue pas d'un envoi jamais tenté.
    // L'adresse n'y figure pas : la référence du prestataire suffit à retrouver le message chez lui.
    if (messageId) ctx.logger.info({ template: log.template, messageId }, "E-mail remis au prestataire");
  } catch (error) {
    await ctx.db.emailLog.update({ where: { id: log.id }, data: { status: "FAILED", attempts: { increment: 1 }, error: (error instanceof Error ? error.message : String(error)).slice(0, 500) } });
    throw error;
  }
}

/** « Taskora <adresse> » ou une adresse seule, comme les accepte nodemailer. */
export function parseAddress(value: string): { email: string; name?: string } {
  const match = /^\s*(.*?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(value);
  if (!match) return { email: value.trim() };
  const name = match[1].replace(/^"(.*)"$/, "$1").trim();
  return name ? { email: match[2], name } : { email: match[2] };
}

export function brevoPayload(config: Pick<Context["config"], "MAIL_FROM" | "SUPPORT_EMAIL">, mail: { to: string; subject: string; html: string; text: string }) {
  return {
    sender: parseAddress(config.MAIL_FROM),
    to: [{ email: mail.to }],
    ...(config.SUPPORT_EMAIL ? { replyTo: { email: config.SUPPORT_EMAIL } } : {}),
    subject: mail.subject,
    htmlContent: mail.html,
    textContent: mail.text,
  };
}

/**
 * Envoi par l'API HTTPS de Brevo. Certains hébergeurs ferment les ports SMTP
 * (Railway hors formule Pro) : HTTPS passe partout. Pas de nouvelle tentative
 * ici : un délai dépassé ne dit pas si le message est parti, et la file
 * relance déjà la tâche.
 */
async function sendWithBrevo(ctx: Context, key: string, mail: { to: string; subject: string; html: string; text: string }): Promise<string | undefined> {
  try {
    const { data } = await ctx.http<{ messageId?: string }>("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": key, accept: "application/json" }, json: brevoPayload(ctx.config, mail), timeoutMs: 15_000 });
    return data.messageId;
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    // Brevo explique son refus (expéditeur non validé, clé révoquée) : c'est ce message qui aide.
    const reason = (error.body as { message?: unknown } | null)?.message;
    throw new Error(`Brevo a refusé l'envoi (${error.status ?? "sans réponse"}${typeof reason === "string" ? ` : ${reason.slice(0, 200)}` : ""})`, { cause: error });
  }
}

/** Message MIME complet, encodé comme l'attend l'API Gmail (base64 adapté aux URL). */
export async function gmailRaw(config: Pick<Context["config"], "MAIL_FROM" | "SUPPORT_EMAIL">, mail: { to: string; subject: string; html: string; text: string }): Promise<string> {
  // nodemailer ne fait ici que composer le message : rien ne part par SMTP.
  const composer = createTransport({ streamTransport: true, buffer: true, newline: "windows" });
  const info = (await composer.sendMail({ from: config.MAIL_FROM, to: mail.to, replyTo: config.SUPPORT_EMAIL, subject: mail.subject, html: mail.html, text: mail.text })) as { message: Buffer };
  return info.message.toString("base64url");
}

let gmailToken: { value: string; expiresAt: number } | null = null;

/** Le jeton d'accès vit une heure : on le garde en mémoire plutôt que d'en redemander un par e-mail. */
async function gmailAccessToken(ctx: Context): Promise<string> {
  const now = ctx.now().getTime();
  if (gmailToken && gmailToken.expiresAt - 60_000 > now) return gmailToken.value;
  try {
    const { data } = await ctx.http<{ access_token: string; expires_in: number }>("https://oauth2.googleapis.com/token", {
      method: "POST",
      form: { client_id: ctx.config.GMAIL_CLIENT_ID ?? "", client_secret: ctx.config.GMAIL_CLIENT_SECRET ?? "", refresh_token: ctx.config.GMAIL_REFRESH_TOKEN ?? "", grant_type: "refresh_token" },
      timeoutMs: 15_000,
    });
    gmailToken = { value: data.access_token, expiresAt: now + data.expires_in * 1000 };
    return data.access_token;
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    // invalid_grant : autorisation retirée dans le compte Google, ou application restée en mode test (jeton valable 7 jours).
    const reason = (error.body as { error?: unknown } | null)?.error;
    throw new Error(`Google a refusé le jeton Gmail (${error.status ?? "sans réponse"}${typeof reason === "string" ? ` : ${reason}` : ""})`, { cause: error });
  }
}

/**
 * Envoi par l'API Gmail en HTTPS, au nom du compte qui a donné l'autorisation.
 * Gmail signe lui-même le message, d'où une bonne remise sans domaine à soi ;
 * en contrepartie, un compte Gmail personnel plafonne à quelques centaines
 * d'envois par jour. Comme pour Brevo, la file se charge des nouvelles tentatives.
 */
async function sendWithGmail(ctx: Context, mail: { to: string; subject: string; html: string; text: string }): Promise<string | undefined> {
  const token = await gmailAccessToken(ctx);
  try {
    const { data } = await ctx.http<{ id?: string }>("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      json: { raw: await gmailRaw(ctx.config, mail) },
      timeoutMs: 15_000,
    });
    return data.id;
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    if (error.status === 401) gmailToken = null;
    const reason = (error.body as { error?: { message?: unknown } } | null)?.error?.message;
    throw new Error(`Gmail a refusé l'envoi (${error.status ?? "sans réponse"}${typeof reason === "string" ? ` : ${reason.slice(0, 200)}` : ""})`, { cause: error });
  }
}

export async function sendPush(ctx: Context, userId: string, type: string, params: Record<string, unknown>, link?: string): Promise<void> {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = ctx.config;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return;
  const account = await ctx.db.user.findUnique({ where: { id: userId }, select: { locale: true, pushSubscriptions: true } });
  if (!account) return;
  const locale = asLocale(account.locale);
  const message = type in EMAIL_TEMPLATES ? renderEmail(ctx.config.WEB_URL, type as EmailTemplate, locale, params as Record<string, string | number>, link) : null;
  // Le texte d'un push s'affiche sur l'écran verrouillé : titre seul, sans montant détaillé.
  const payload = JSON.stringify({ title: "Taskora", body: message?.subject ?? (locale === "fr" ? "Du nouveau sur votre compte" : "News on your account"), url: `/${locale}${link ?? "/app/notifications"}` });
  for (const subscription of account.pushSubscriptions) {
    try {
      await sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload, {
        vapidDetails: { subject: `mailto:${ctx.config.SUPPORT_EMAIL ?? "support@localhost"}`, publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY },
        TTL: 86_400,
      });
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      // 404 et 410 : l'abonnement n'existe plus chez le navigateur.
      if (status === 404 || status === 410) await ctx.db.pushSubscription.deleteMany({ where: { id: subscription.id } });
      else ctx.logger.warn({ err: error }, "Push non distribué");
    }
  }
}

/** Alerte destinée à l'équipe : anomalie du registre, partenaire en panne. */
export async function alertTeam(ctx: Context, title: string, detail: string): Promise<void> {
  ctx.logger.error({ alert: title, detail }, `ALERTE : ${title}`);
  if (!ctx.config.ALERT_EMAIL) return;
  if (!(await ctx.store.claim(`alert:${title}`, 3600))) return;
  await queueEmail(ctx, { to: ctx.config.ALERT_EMAIL, locale: "fr", template: "TEAM_ALERT", params: { title, detail } });
}

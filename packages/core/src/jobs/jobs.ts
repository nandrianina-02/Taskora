import { checkIntegrity } from "../ledger/ledger.js";
import { processDataRequests } from "../users/profile.js";
import { closeStaleTickets } from "../communication/support.js";
import { alertTeam, queueEmail, sendEmail, sendPush } from "../communication/notify.js";
import { processWebhook, sweepWebhooks } from "../conversions/process.js";
import { assessActiveUsers, assessUser } from "../fraud/risk.js";
import { queueDueSyncs, retireOffers, syncPartner } from "../offers/sync.js";
import { checkPartners } from "../partners/manage.js";
import { backupDatabase } from "../platform/backup.js";
import { toJson, type Context } from "../platform/context.js";
import { notFound } from "../platform/errors.js";
import type { JobName, JobPayloads, QueueName } from "../platform/queue.js";
import { monthlyReports, storeReport, type ReportFormat, type ReportKind } from "../reports/generate.js";
import { releaseDueRewards } from "../rewards/rewards.js";
import { overdueSubmissions } from "../tasks/tasks.js";
import { reconcilePayouts, sendPayout } from "../withdrawals/payouts.js";
import { refreshRates } from "../withdrawals/rates.js";
import { workQueues } from "../analytics/platform.js";
import { treasuryPosition } from "../finance/treasury.js";
import { formatUsd } from "@taskora/shared";

interface Job {
  queue: QueueName;
  cron: string;
  descriptionFr: string;
  descriptionEn: string;
  /** Au-delà, un autre processus peut reprendre la tâche. */
  lockMinutes: number;
  /**
   * Ne tourne que dans les workers : un lancement manuel depuis l'administration
   * passe alors par la file au lieu de s'exécuter dans l'API, qui n'a ni les
   * outils ni les variables nécessaires.
   */
  workerOnly?: boolean;
  run(ctx: Context): Promise<unknown>;
}

const job = (queue: QueueName, cron: string, descriptionFr: string, descriptionEn: string, lockMinutes: number, run: Job["run"]): Job => ({ queue, cron, descriptionFr, descriptionEn, lockMinutes, run });

/** Automatisations du CDC 22. Heures en UTC ; chacune peut être relancée sans effet double. */
export const JOBS = {
  "offers.sync": job("offers", "*/5 * * * *", "Lancer les synchronisations de missions arrivées à échéance", "Start mission syncs that are due", 5, queueDueSyncs),
  "offers.retire": job("offers", "*/15 * * * *", "Retirer les missions expirées ou disparues", "Retire expired or missing missions", 10, retireOffers),
  "partners.check": job("offers", "20 */2 * * *", "Contrôler la connexion aux partenaires", "Check partner connections", 15, checkPartners),
  "conversions.sweep": job("conversions", "*/5 * * * *", "Reprendre les notifications partenaires non traitées", "Retry unprocessed partner callbacks", 5, sweepWebhooks),
  "rewards.release": job("conversions", "*/10 * * * *", "Rendre disponibles les récompenses arrivées à échéance", "Release rewards whose hold has ended", 10, releaseDueRewards),
  "tasks.overdue": job("conversions", "15 * * * *", "Signaler les micro-tâches à examiner en retard", "Flag overdue micro-task reviews", 5, reportOverdue),
  "payouts.reconcile": job("payouts", "*/10 * * * *", "Vérifier les paiements dont l'issue est incertaine", "Check payments with an uncertain outcome", 10, reconcilePayouts),
  "rates.refresh": job("payouts", "5 */6 * * *", "Relever les taux de change", "Refresh exchange rates", 5, refreshRates),
  "database.backup": { ...job("reports", "15 2 * * *", "Sauvegarder la base (si BACKUP_IN_WORKERS est actif)", "Back up the database (when BACKUP_IN_WORKERS is on)", 60, backupDatabase), workerOnly: true },
  "ledger.check": job("payouts", "30 2 * * *", "Contrôler l'intégrité du registre", "Check ledger integrity", 30, checkLedger),
  "fraud.assess": job("fraud", "0 3 * * *", "Réévaluer le risque des comptes actifs", "Reassess the risk of active accounts", 30, assessActiveUsers),
  "emails.retry": job("notifications", "*/10 * * * *", "Signaler les e-mails en échec", "Flag failed e-mails", 5, checkEmails),
  "privacy.requests": job("reports", "0 4 * * *", "Traiter les exports et suppressions de données", "Process data exports and deletions", 30, processDataRequests),
  "privacy.retention": job("reports", "0 5 * * *", "Purger les données arrivées en fin de conservation", "Purge data past its retention period", 30, purge),
  "support.close": job("reports", "30 4 * * *", "Fermer les demandes sans réponse du membre", "Close tickets without a member reply", 5, closeStaleTickets),
  "reports.daily": job("reports", "0 6 * * *", "Envoyer le point quotidien à l'équipe", "Send the daily summary to the team", 10, dailyDigest),
  "reports.monthly": job("reports", "0 7 1 * *", "Produire les rapports du mois écoulé", "Produce last month's reports", 30, monthlyReports),
} as const satisfies Record<string, Job>;

export type ScheduledName = keyof typeof JOBS;

async function reportOverdue(ctx: Context) {
  const result = await overdueSubmissions(ctx);
  if (result.overdue > 0) await alertTeam(ctx, "Micro-tâches en attente d'examen", `${result.overdue} soumissions dépassent le délai annoncé, pour ${result.amount}.`);
  return result;
}

async function checkLedger(ctx: Context) {
  const issues = await checkIntegrity(ctx.db);
  await ctx.db.reconciliationRun.create({ data: { kind: "LEDGER", status: issues.length ? "ISSUES" : "OK", issues: issues.length, result: toJson(issues) } });
  if (issues.length) {
    // Un registre incohérent met les retraits en pause : mieux vaut attendre que payer à tort.
    await ctx.db.$transaction(async (tx) => {
      await tx.systemSetting.upsert({ where: { key: "withdrawals.paused" }, create: { key: "withdrawals.paused", value: true }, update: { value: true } });
      await tx.settingHistory.create({ data: { key: "withdrawals.paused", before: false, after: true, reason: "Anomalie détectée par le contrôle du registre" } });
    });
    ctx.settings.invalidate();
    await alertTeam(ctx, "Anomalie dans le registre", issues.slice(0, 10).map((issue) => `${issue.code} ${issue.subject ?? ""} : ${issue.detail}`).join("\n"));
  }
  return { issues: issues.length };
}

async function checkEmails(ctx: Context) {
  const since = new Date(ctx.now().getTime() - 3_600_000);
  const failed = await ctx.db.emailLog.count({ where: { status: "FAILED", createdAt: { gte: since } } });
  if (failed >= 10) ctx.logger.error({ failed }, "La messagerie refuse les envois");
  return { failed };
}

/**
 * Conservation limitée (CDC 21). Le registre, l'audit et les retraits ne sont
 * jamais purgés ; tout le reste a une durée de vie.
 */
async function purge(ctx: Context) {
  const now = ctx.now().getTime();
  const days = (count: number) => new Date(now - count * 86_400_000);
  const [logDays, webhookDays] = await Promise.all([ctx.settings.get("privacy.logRetentionDays"), ctx.settings.get("privacy.webhookRetentionDays")]);
  const logs = days(Math.max(30, logDays));
  const [sessions, tokens, security, admin, emails, notifications, webhooks, clicks, risk, syncs, runs, rates] = await Promise.all([
    ctx.db.userSession.deleteMany({ where: { OR: [{ expiresAt: { lt: days(30) } }, { revokedAt: { lt: days(90) } }] } }),
    ctx.db.authToken.deleteMany({ where: { expiresAt: { lt: days(7) } } }),
    ctx.db.securityEvent.deleteMany({ where: { createdAt: { lt: logs } } }),
    ctx.db.adminLog.deleteMany({ where: { createdAt: { lt: logs } } }),
    ctx.db.emailLog.deleteMany({ where: { createdAt: { lt: logs } } }),
    ctx.db.notification.deleteMany({ where: { createdAt: { lt: days(180) }, readAt: { not: null } } }),
    // L'évènement reste, pour le dédoublonnage ; son contenu disparaît.
    ctx.db.webhookEvent.updateMany({ where: { receivedAt: { lt: days(Math.max(60, webhookDays)) }, body: { not: null } }, data: { body: null, headers: {}, ip: null } }),
    ctx.db.offerClick.updateMany({ where: { createdAt: { lt: logs }, OR: [{ ipHash: { not: null } }, { userAgent: { not: null } }] }, data: { ipHash: null, userAgent: null } }),
    ctx.db.riskAssessment.deleteMany({ where: { createdAt: { lt: logs } } }),
    ctx.db.partnerSyncLog.deleteMany({ where: { startedAt: { lt: days(90) } } }),
    ctx.db.reconciliationRun.deleteMany({ where: { createdAt: { lt: days(400) }, status: "OK" } }),
    ctx.db.exchangeRate.deleteMany({ where: { fetchedAt: { lt: days(400) }, withdrawals: { none: {} } } }),
  ]);
  return Object.fromEntries(Object.entries({ sessions, tokens, security, admin, emails, notifications, webhooks, clicks, risk, syncs, runs, rates }).map(([key, value]) => [key, value.count]));
}

async function dailyDigest(ctx: Context) {
  if (!ctx.config.ALERT_EMAIL) return { sent: false };
  const [queues, treasury] = await Promise.all([workQueues(ctx), treasuryPosition(ctx)]);
  const lines = [
    `Retraits à examiner : ${queues.withdrawals} (${formatUsd(queues.withdrawalsMicros)})`,
    `Retraits à payer : ${queues.toPay}`,
    `Paiements à l'issue incertaine : ${queues.unknownPayments}`,
    `Récompenses en vérification : ${queues.rewardsInReview}`,
    `Micro-tâches à examiner : ${queues.submissions}`,
    `Contestations : ${queues.disputes}`,
    `Demandes d'assistance : ${queues.tickets}`,
    `Alertes antifraude : ${queues.fraud}`,
    `Trésorerie : ${formatUsd(treasury.cash)} pour ${formatUsd(treasury.owedAvailable + treasury.owedLocked)} dus aux membres`,
  ];
  await queueEmail(ctx, { to: ctx.config.ALERT_EMAIL, locale: "fr", template: "TEAM_ALERT", params: { title: "Point quotidien", detail: lines.join("\n") } });
  return { sent: true };
}

// --- Exécution --------------------------------------------------------------

/**
 * Exécute une tâche programmée. Le verrou en base empêche deux instances de la
 * lancer ensemble, même si la file la distribue deux fois.
 */
export async function runScheduled(ctx: Context, name: string, options: { force?: boolean } = {}): Promise<unknown> {
  const definition = (JOBS as Record<string, Job>)[name];
  if (!definition) throw notFound("Tâche");
  const now = ctx.now();
  await declare(ctx, name, definition);
  const claimed = await ctx.db.scheduledJob.updateMany({
    where: { name, ...(options.force ? {} : { enabled: true }), OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
    data: { lockedUntil: new Date(now.getTime() + definition.lockMinutes * 60_000), lastRunAt: now },
  });
  if (claimed.count === 0) return { skipped: true };
  const started = Date.now();
  try {
    const result = await definition.run(ctx);
    await ctx.db.scheduledJob.update({ where: { name }, data: { lockedUntil: null, lastStatus: "OK", lastError: null, lastDurationMs: Date.now() - started, lastResult: toJson(result ?? {}) } });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await ctx.db.scheduledJob.update({ where: { name }, data: { lockedUntil: null, lastStatus: "ERROR", lastError: message.slice(0, 1000), lastDurationMs: Date.now() - started } });
    await alertTeam(ctx, `Tâche ${name} en échec`, message);
    throw error;
  }
}

async function declare(ctx: Context, name: string, { queue, cron, descriptionFr, descriptionEn }: Job): Promise<void> {
  const data = { queue, cron, descriptionFr, descriptionEn };
  // Sans cette ligne, une tâche jamais enregistrée serait sautée sans bruit.
  await ctx.db.scheduledJob.upsert({ where: { name }, create: { name, ...data }, update: data });
}

/** Aligne la table et la file sur le code : ajouter une tâche ne demande rien d'autre. */
export async function registerSchedules(ctx: Context, queues: readonly QueueName[]): Promise<void> {
  for (const [name, definition] of Object.entries<Job>(JOBS)) {
    if (!queues.includes(definition.queue)) continue;
    await declare(ctx, name, definition);
    await ctx.queue.schedule(definition.queue, name, definition.cron);
  }
}

/** Point d'entrée unique des workers : chaque file traite ses propres tâches. */
export async function handleJob(ctx: Context, name: JobName, payload: unknown): Promise<unknown> {
  const of = <N extends JobName>() => payload as JobPayloads[N];
  switch (name) {
    case "scheduled.run":
      return runScheduled(ctx, of<"scheduled.run">().name, { force: of<"scheduled.run">().force });
    case "offers.sync":
      return syncPartner(ctx, of<"offers.sync">().partnerId);
    case "conversions.webhook":
      return processWebhook(ctx, of<"conversions.webhook">().eventId);
    case "payouts.send":
      return sendPayout(ctx, of<"payouts.send">().withdrawalId);
    case "fraud.assess":
      return assessUser(ctx, of<"fraud.assess">().userId, of<"fraud.assess">().trigger);
    case "notifications.email": {
      const input = of<"notifications.email">();
      return sendEmail(ctx, input.emailLogId, input.params, input.link);
    }
    case "notifications.push": {
      const input = of<"notifications.push">();
      return sendPush(ctx, input.userId, input.type, input.params, input.link);
    }
    case "reports.generate": {
      const input = of<"reports.generate">();
      return storeReport(ctx, input.kind as ReportKind, input.period, input.format as ReportFormat, null);
    }
  }
}

const CONCURRENCY: Record<QueueName, number> = { offers: 3, conversions: 8, payouts: 2, fraud: 4, notifications: 8, reports: 1 };

/** Démarre le traitement d'une ou plusieurs files dans le processus courant. */
export async function startWorkers(ctx: Context, queues: readonly QueueName[]): Promise<void> {
  for (const queue of queues) ctx.queue.work(queue, (name, payload) => handleJob(ctx, name, payload), CONCURRENCY[queue]);
  await registerSchedules(ctx, queues);
  ctx.logger.info({ queues }, "Files prises en charge");
}

import { timingSafeEqual } from "node:crypto";
import { Controller, Get, Header, Inject, Req } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { DomainError, type Context } from "@taskora/core";
import { CONTEXT, DuringMaintenance, NoCsrf, Public } from "../http/decorators.js";
import { counters } from "../http/middleware.js";
import type { ApiRequest } from "../http/request.js";

const escape = (value: string) => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * Métriques au format texte de Prometheus, écrites à la main : le paquet
 * habituel est abandonné, et le besoin tient en quelques lignes. Les gauges
 * métier signalent ce qui doit déclencher une alerte (CDC 27, 28).
 */
@ApiExcludeController()
@Public()
@NoCsrf()
@DuringMaintenance()
@Controller("metrics")
export class MetricsController {
  private cache: { at: number; text: string } | null = null;

  constructor(@Inject(CONTEXT) private readonly ctx: Context) {}

  private authorize(request: ApiRequest): void {
    const token = this.ctx.config.INTERNAL_TOKEN;
    if (!token) {
      if (this.ctx.config.isStrict) throw new DomainError("NOT_FOUND", "Ressource introuvable", 404);
      return;
    }
    const given = Buffer.from(request.get("authorization")?.replace(/^Bearer /, "") ?? "");
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new DomainError("NOT_FOUND", "Ressource introuvable", 404);
  }

  private async business(): Promise<string> {
    if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.text;
    const db = this.ctx.db;
    const hourAgo = new Date(Date.now() - 3_600_000);
    const [webhooks, withdrawals, unknownPayments, ledger, jobs, partners, emails, paused] = await Promise.all([
      db.webhookEvent.groupBy({ by: ["status"], where: { status: { in: ["RECEIVED", "PROCESSING", "FAILED"] } }, _count: true }),
      db.withdrawal.groupBy({ by: ["status"], where: { status: { in: ["REQUESTED", "IN_REVIEW", "APPROVED", "PROCESSING"] } }, _count: true }),
      db.paymentTransaction.count({ where: { status: "UNKNOWN" } }),
      db.reconciliationRun.findFirst({ where: { kind: "LEDGER" }, orderBy: { createdAt: "desc" }, select: { issues: true, createdAt: true } }),
      db.scheduledJob.count({ where: { lastStatus: "ERROR" } }),
      db.partner.count({ where: { status: "ACTIVE", connectionStatus: "FAILED" } }),
      db.emailLog.count({ where: { status: "FAILED", createdAt: { gte: hourAgo } } }),
      this.ctx.settings.get("withdrawals.paused"),
    ]);
    const lines = [
      "# HELP taskora_webhooks_pending Notifications partenaires non traitées, par état.",
      "# TYPE taskora_webhooks_pending gauge",
      ...webhooks.map((row) => `taskora_webhooks_pending{status="${row.status}"} ${row._count}`),
      "# HELP taskora_withdrawals_open Demandes de retrait ouvertes, par statut.",
      "# TYPE taskora_withdrawals_open gauge",
      ...withdrawals.map((row) => `taskora_withdrawals_open{status="${row.status}"} ${row._count}`),
      "# HELP taskora_payments_unknown Paiements dont l'issue est inconnue : à réconcilier avant toute relance.",
      "# TYPE taskora_payments_unknown gauge",
      `taskora_payments_unknown ${unknownPayments}`,
      "# HELP taskora_ledger_issues Anomalies trouvées par le dernier contrôle du registre.",
      "# TYPE taskora_ledger_issues gauge",
      `taskora_ledger_issues ${ledger?.issues ?? 0}`,
      "# HELP taskora_ledger_last_check_seconds Horodatage du dernier contrôle du registre.",
      "# TYPE taskora_ledger_last_check_seconds gauge",
      `taskora_ledger_last_check_seconds ${ledger ? Math.floor(ledger.createdAt.getTime() / 1000) : 0}`,
      "# HELP taskora_jobs_failing Tâches programmées dont la dernière exécution a échoué.",
      "# TYPE taskora_jobs_failing gauge",
      `taskora_jobs_failing ${jobs}`,
      "# HELP taskora_partners_failing Partenaires actifs injoignables.",
      "# TYPE taskora_partners_failing gauge",
      `taskora_partners_failing ${partners}`,
      "# HELP taskora_emails_failed_last_hour E-mails en échec sur la dernière heure.",
      "# TYPE taskora_emails_failed_last_hour gauge",
      `taskora_emails_failed_last_hour ${emails}`,
      "# HELP taskora_withdrawals_paused Retraits suspendus (1) ou ouverts (0).",
      "# TYPE taskora_withdrawals_paused gauge",
      `taskora_withdrawals_paused ${paused ? 1 : 0}`,
    ];
    this.cache = { at: Date.now(), text: lines.join("\n") };
    return this.cache.text;
  }

  @Get()
  @Header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
  @Header("Cache-Control", "no-store")
  async metrics(@Req() request: ApiRequest): Promise<string> {
    this.authorize(request);
    const memory = process.memoryUsage();
    const http = [
      "# HELP taskora_http_requests_total Requêtes servies par cette instance.",
      "# TYPE taskora_http_requests_total counter",
      ...[...counters.requests].map(([key, value]) => {
        const [method = "", status = ""] = key.split(" ");
        return `taskora_http_requests_total{method="${escape(method)}",status="${escape(status)}"} ${value}`;
      }),
      "# HELP taskora_http_request_duration_ms Durée cumulée des requêtes.",
      "# TYPE taskora_http_request_duration_ms summary",
      `taskora_http_request_duration_ms_sum ${counters.durations.sum.toFixed(1)}`,
      `taskora_http_request_duration_ms_count ${counters.durations.count}`,
      "# HELP taskora_http_rate_limited_total Requêtes refusées par la limite globale.",
      "# TYPE taskora_http_rate_limited_total counter",
      `taskora_http_rate_limited_total ${counters.rateLimited}`,
      "# HELP taskora_process_uptime_seconds Durée de fonctionnement.",
      "# TYPE taskora_process_uptime_seconds gauge",
      `taskora_process_uptime_seconds ${Math.floor(process.uptime())}`,
      "# HELP taskora_process_resident_memory_bytes Mémoire résidente.",
      "# TYPE taskora_process_resident_memory_bytes gauge",
      `taskora_process_resident_memory_bytes ${memory.rss}`,
    ];
    return `${[...http, await this.business()].join("\n")}\n`;
  }
}

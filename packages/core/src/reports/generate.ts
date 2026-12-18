import { countryName, microsToDecimal } from "@taskora/shared";
import { financeReport, missionReport, partnerReport, userReport } from "../analytics/platform.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { randomToken } from "../platform/crypto.js";
import { DomainError, notFound } from "../platform/errors.js";
import { toCsv, toPdf, toXlsx, type Table } from "./tables.js";

export const REPORT_KINDS = ["finance", "partners", "missions", "users", "withdrawals", "ledger"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_FORMATS = ["csv", "xlsx", "pdf"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

const MIMES: Record<ReportFormat, string> = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };
const TITLES: Record<ReportKind, string> = { finance: "Rapport financier", partners: "Rapport partenaires", missions: "Rapport missions", users: "Rapport utilisateurs", withdrawals: "Rapport des retraits", ledger: "Journal des écritures" };

const usd = (micros: bigint) => Number(microsToDecimal(micros));
const percent = (value: number | null) => (value === null ? "" : Math.round(value * 1000) / 10);

/** « 2026-11 » ou « 2026-11-01_2026-11-30 ». */
export function parsePeriod(period: string): { from: Date; to: Date; label: string } {
  const month = /^(\d{4})-(\d{2})$/.exec(period);
  if (month) {
    const from = new Date(Date.UTC(Number(month[1]), Number(month[2]) - 1, 1));
    return { from, to: new Date(Date.UTC(Number(month[1]), Number(month[2]), 1)), label: period };
  }
  const range = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(period);
  if (!range || range[1]! > range[2]!) throw new DomainError("INVALID_PERIOD", "Période invalide", 422, { field: "period" });
  return { from: new Date(`${range[1]}T00:00:00Z`), to: new Date(Date.parse(`${range[2]}T00:00:00Z`) + 86_400_000), label: `du ${range[1]} au ${range[2]}` };
}

async function tables(ctx: Context, kind: ReportKind, from: Date, to: Date): Promise<Table[]> {
  switch (kind) {
    case "finance": {
      const report = await financeReport(ctx, from, to);
      const { money, treasury } = report;
      return [
        {
          title: "Activité de la période",
          header: ["Poste", "USD"],
          rows: [
            ["Conversions annoncées", usd(money.announcedMicros)],
            ["Conversions confirmées", usd(money.confirmedMicros)],
            ["Versements partenaires reçus", usd(money.receivedMicros)],
            ["Récompenses rendues disponibles", usd(money.userMicros)],
            ["Commission confirmée", usd(money.commissionMicros)],
            ["Annulations", usd(money.reversedMicros)],
            ["Retraits payés", usd(money.withdrawnMicros)],
            ["Frais de retrait perçus", usd(money.feesMicros)],
            ["Parrainage", usd(report.referralMicros)],
            ["Campagnes", usd(report.campaignMicros)],
          ],
        },
        {
          title: "Situation à ce jour",
          header: ["Compte", "USD"],
          rows: [
            ["Trésorerie", usd(treasury.cash)],
            ["Dû aux membres, disponible", usd(treasury.owedAvailable)],
            ["Dû aux membres, réservé", usd(treasury.owedLocked)],
            ["Dû aux membres, en attente", usd(treasury.owedPending)],
            ["Créances partenaires confirmées", usd(treasury.receivable)],
            ["Créances partenaires non confirmées", usd(treasury.unconfirmed)],
            ["Réserve", usd(treasury.reserve)],
            ["Commission cumulée", usd(treasury.commission)],
            ["Écarts de versement", usd(treasury.variance)],
          ],
        },
        { title: "Par pays", header: ["Pays", "Revenu confirmé", "Part des membres", "Commission", "Retraits payés"], rows: report.countries.map((row) => [countryName(row.country), usd(row.grossMicros), usd(row.userMicros), usd(row.commissionMicros), usd(row.withdrawnMicros)]) },
        { title: "Par moyen de retrait", header: ["Moyen", "Nombre", "Montant", "Frais perçus"], rows: report.methods.map((row) => [row.channel, row.count, usd(row.amountMicros), usd(row.feeMicros)]) },
      ];
    }
    case "partners":
      return [
        {
          title: "Partenaires",
          header: ["Partenaire", "Statut", "Missions", "Démarrages", "Conversions", "Validées", "Refusées", "Annulées", "Revenu USD", "Commission USD", "Taux %", "Délai h", "Erreurs"],
          rows: (await partnerReport(ctx, from, to)).map((row) => [row.name, row.status, row.offers, row.starts, row.conversions, row.approved, row.rejected, row.reversed, usd(row.revenueMicros), usd(row.commissionMicros), percent(row.conversionRate), row.validationHours === null ? "" : Math.round(row.validationHours), row.syncErrors]),
        },
      ];
    case "missions":
      return [
        {
          title: "Missions",
          header: ["Mission", "Partenaire", "Catégorie", "Affichages", "Démarrages", "Conversions", "Refus", "Revenu USD", "Réussite %"],
          rows: (await missionReport(ctx, from, to)).map((row) => [row.title, row.partner, row.category, row.impressions, row.starts, row.conversions, row.rejected, usd(row.revenue), percent(row.successRate)]),
        },
      ];
    case "users": {
      const report = await userReport(ctx, from, to);
      return [
        {
          title: "Parcours des nouveaux membres",
          header: ["Étape", "Membres"],
          rows: [["Inscrits", report.funnel.signups], ["E-mail vérifié", report.funnel.verified], ["Première mission démarrée", report.funnel.started], ["Première récompense validée", report.funnel.converted], ["Premier retrait payé", report.funnel.withdrew], ["Délai moyen avant la première mission (heures)", report.funnel.firstHours === null ? "" : Math.round(report.funnel.firstHours)]],
        },
        { title: "Inscriptions par pays", header: ["Pays", "Inscriptions"], rows: report.countries.map((row) => [countryName(row.country), row.signups]) },
        { title: "Fidélité par semaine", header: ["Semaine", "Inscrits", "S+1 %", "S+2 %", "S+4 %", "S+8 %"], rows: report.cohorts.map((row) => [row.week, row.size, ...[row.w1, row.w2, row.w4, row.w8].map((value) => percent(row.size ? value / row.size : null))]) },
      ];
    }
    case "withdrawals": {
      const rows = await ctx.db.withdrawal.findMany({ where: { createdAt: { gte: from, lt: to } }, orderBy: { createdAt: "asc" }, take: 50_000, include: { payments: { where: { status: "SUCCEEDED" }, select: { provider: true, providerRef: true, costMicros: true } }, user: { select: { country: true } } } });
      return [
        {
          title: "Retraits",
          header: ["Référence", "Date", "Pays", "Moyen", "Statut", "Montant USD", "Frais USD", "Devise", "Montant versé", "Taux", "Prestataire", "Référence prestataire", "Coût USD", "Payé le"],
          rows: rows.map((row) => [row.reference, row.createdAt.toISOString(), row.user.country, row.channelCode, row.status, usd(row.amountMicros), usd(row.feeMicros), row.payoutCurrency, Number(row.payoutAmount), Number(row.rateApplied), row.payments[0]?.provider, row.payments[0]?.providerRef, row.payments[0] ? usd(row.payments[0].costMicros) : "", row.paidAt?.toISOString()]),
        },
      ];
    }
    case "ledger": {
      const rows = await ctx.db.ledgerEntry.findMany({ where: { createdAt: { gte: from, lt: to } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 100_000, include: { account: { select: { code: true } }, transaction: { select: { reference: true, type: true, description: true } } } });
      return [
        {
          title: "Écritures",
          header: ["Opération", "Date", "Type", "Description", "Compte", "Débit USD", "Crédit USD", "Solde USD"],
          rows: rows.map((row) => [row.transaction.reference, row.createdAt.toISOString(), row.transaction.type, row.transaction.description, row.account.code, row.direction === "DEBIT" ? usd(row.amountMicros) : "", row.direction === "CREDIT" ? usd(row.amountMicros) : "", usd(row.balanceAfterMicros)]),
        },
      ];
    }
  }
}

export async function buildReport(ctx: Context, kind: ReportKind, period: string, format: ReportFormat): Promise<{ name: string; mime: string; data: Buffer }> {
  const { from, to, label } = parsePeriod(period);
  const content = await tables(ctx, kind, from, to);
  const name = `taskora-${kind}-${period}.${format}`;
  if (format === "xlsx") return { name, mime: MIMES.xlsx, data: await toXlsx(content) };
  if (format === "pdf") {
    if (kind === "ledger" || kind === "withdrawals") throw new DomainError("FORMAT_UNSUPPORTED", "Ce rapport est trop large pour un PDF : choisissez CSV ou Excel", 422);
    return { name, mime: MIMES.pdf, data: await toPdf({ title: TITLES[kind], subtitle: `Période : ${label}. Montants en dollars américains.`, tables: content, footer: "Taskora, document interne" }) };
  }
  // Un fichier CSV ne porte qu'un tableau : les suivants sont placés à la suite.
  const parts = content.map((table, index) => {
    const body = toCsv(table.header, table.rows);
    return content.length === 1 ? body : `${index === 0 ? "﻿" : ""}${table.title}\r\n${body.replace("﻿", "")}`;
  });
  return { name, mime: MIMES.csv, data: Buffer.from(parts.join("\r\n")) };
}

/** Produit le rapport et le conserve : un rapport mensuel doit rester identique une fois clos. */
export async function storeReport(ctx: Context, kind: ReportKind, period: string, format: ReportFormat, actor: Actor | null): Promise<{ id: string }> {
  const report = await buildReport(ctx, kind, period, format);
  const fileKey = `reports/${period}/${kind}-${randomToken(9)}.${format}`;
  await ctx.storage.put(fileKey, report.data, report.mime);
  const previous = await ctx.db.reportFile.findUnique({ where: { kind_period_format: { kind, period, format } } });
  const saved = await ctx.db.reportFile.upsert({
    where: { kind_period_format: { kind, period, format } },
    create: { kind, period, format, fileKey, size: report.data.length, generatedBy: actor?.id },
    update: { fileKey, size: report.data.length, generatedBy: actor?.id, createdAt: ctx.now() },
  });
  if (previous) await ctx.storage.delete(previous.fileKey).catch(() => undefined);
  if (actor) await audit(ctx.db, { actorId: actor.id, action: "report.generate", entity: "report", entityId: saved.id, after: { kind, period, format }, origin: actor });
  return { id: saved.id };
}

export async function readReport(ctx: Context, id: string): Promise<{ name: string; mime: string; data: Buffer }> {
  const report = await ctx.db.reportFile.findUnique({ where: { id } });
  if (!report) throw notFound("Rapport");
  return { name: `taskora-${report.kind}-${report.period}.${report.format}`, mime: MIMES[report.format as ReportFormat], data: await ctx.storage.get(report.fileKey) };
}

/** Le premier du mois, les rapports du mois écoulé sont produits dans les trois formats utiles. */
export async function monthlyReports(ctx: Context): Promise<{ produced: number }> {
  const now = ctx.now();
  const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  let produced = 0;
  for (const [kind, format] of [["finance", "pdf"], ["finance", "xlsx"], ["partners", "xlsx"], ["withdrawals", "xlsx"], ["ledger", "csv"]] as const) {
    if (await ctx.db.reportFile.count({ where: { kind, period, format } })) continue;
    await storeReport(ctx, kind, period, format, null);
    produced += 1;
  }
  return { produced };
}

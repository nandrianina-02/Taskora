import { formatCurrency, formatUsd, type Locale } from "@taskora/shared";
import type { Context } from "../platform/context.js";
import { notFound } from "../platform/errors.js";
import { readTransaction, transactionLabel } from "../wallet/views.js";
import { toPdf } from "./tables.js";

const dateTime = (value: Date, locale: Locale, timeZone: string) => new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { dateStyle: "long", timeStyle: "short", timeZone }).format(value);

async function holder(ctx: Context, userId: string) {
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, timezone: true, profile: { select: { firstName: true, lastName: true } } } });
  return { name: `${user.profile?.firstName ?? ""} ${user.profile?.lastName ?? ""}`.trim(), email: user.email, timezone: user.timezone };
}

/** Reçu d'une opération du portefeuille (CDC 9.5). */
export async function transactionReceipt(ctx: Context, userId: string, id: string, locale: Locale): Promise<{ name: string; data: Buffer }> {
  const fr = locale === "fr";
  const [operation, owner] = await Promise.all([readTransaction(ctx, userId, id), holder(ctx, userId)]);
  const facts: Array<[string, string]> = [
    [fr ? "Référence" : "Reference", operation.reference],
    [fr ? "Date" : "Date", `${dateTime(operation.createdAt, locale, owner.timezone)} (${owner.timezone})`],
    [fr ? "Titulaire" : "Account holder", `${owner.name}, ${owner.email}`],
    [fr ? "Opération" : "Operation", transactionLabel(operation.type, locale)],
    [fr ? "Objet" : "Details", operation.description],
    [fr ? "Montant" : "Amount", formatUsd(operation.amountMicros, locale, { sign: true })],
  ];
  if (operation.reward) facts.push([fr ? "Partenaire" : "Partner", operation.reward.partner], [fr ? "Conversion" : "Conversion", operation.reward.conversionReference]);
  if (operation.withdrawal) facts.push([fr ? "Retrait" : "Withdrawal", operation.withdrawal.reference], [fr ? "Destination" : "Destination", operation.withdrawal.destinationMask]);
  const data = await toPdf({
    title: fr ? "Reçu d'opération" : "Transaction receipt",
    facts,
    footer: fr ? "Document produit par Taskora à partir du registre des opérations." : "Issued by Taskora from its transaction ledger.",
  });
  return { name: `taskora-${operation.reference}.pdf`, data };
}

export async function withdrawalReceipt(ctx: Context, userId: string, id: string, locale: Locale): Promise<{ name: string; data: Buffer }> {
  const fr = locale === "fr";
  const [withdrawal, owner] = await Promise.all([
    ctx.db.withdrawal.findFirst({ where: { id, userId, status: "PAID" }, include: { channel: true, exchangeRate: true, payments: { where: { status: "SUCCEEDED" } } } }),
    holder(ctx, userId),
  ]);
  if (!withdrawal) throw notFound("Retrait payé");
  const facts: Array<[string, string]> = [
    [fr ? "Référence" : "Reference", withdrawal.reference],
    [fr ? "Demandé le" : "Requested on", dateTime(withdrawal.createdAt, locale, owner.timezone)],
    [fr ? "Payé le" : "Paid on", dateTime(withdrawal.paidAt ?? withdrawal.updatedAt, locale, owner.timezone)],
    [fr ? "Titulaire" : "Account holder", `${owner.name}, ${owner.email}`],
    [fr ? "Moyen" : "Method", fr ? withdrawal.channel.nameFr : withdrawal.channel.nameEn],
    [fr ? "Bénéficiaire" : "Recipient", `${withdrawal.holderName}, ${withdrawal.destinationMask}`],
    [fr ? "Montant demandé" : "Requested amount", formatUsd(withdrawal.amountMicros, locale)],
    [fr ? "Frais" : "Fees", formatUsd(withdrawal.feeMicros, locale)],
    [fr ? "Taux appliqué" : "Applied rate", `1 USD = ${withdrawal.rateApplied.toString()} ${withdrawal.payoutCurrency}${withdrawal.exchangeRate ? ` (${withdrawal.exchangeRate.source})` : ""}`],
    [fr ? "Montant versé" : "Amount paid", formatCurrency(withdrawal.payoutAmount.toString(), withdrawal.payoutCurrency, locale)],
  ];
  const providerRef = withdrawal.payments[0]?.providerRef;
  if (providerRef) facts.push([fr ? "Référence du prestataire" : "Provider reference", providerRef]);
  const data = await toPdf({ title: fr ? "Reçu de retrait" : "Withdrawal receipt", facts, footer: "Taskora" });
  return { name: `taskora-${withdrawal.reference}.pdf`, data };
}

import type { FinancialAdjustment } from "@taskora/database";
import { parseUsd } from "@taskora/shared";
import { notify } from "../communication/notify.js";
import { credit, debit, post, system, transact, user } from "../ledger/ledger.js";
import { audit, lockRow, type Actor, type Context } from "../platform/context.js";
import { conflict, DomainError, notFound } from "../platform/errors.js";

const absolute = (value: bigint) => (value < 0n ? -value : value);

/**
 * Un solde ne se corrige jamais directement (CDC 9.4, 32) : une personne
 * propose un ajustement motivé, une autre l'approuve, et le registre porte
 * l'écriture. Seuls les petits montants peuvent être approuvés seul.
 */
export async function requestAdjustment(ctx: Context, input: { userId: string; amountMicros: bigint; reason: string }, actor: Actor): Promise<FinancialAdjustment> {
  if (input.amountMicros === 0n) throw new DomainError("INVALID_AMOUNT", "Le montant ne peut pas être nul", 422, { field: "amount" });
  if (input.userId === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas ajuster votre propre solde", 403);
  if (!(await ctx.db.user.count({ where: { id: input.userId } }))) throw notFound("Utilisateur");
  return ctx.db.$transaction(async (tx) => {
    const adjustment = await tx.financialAdjustment.create({ data: { userId: input.userId, amountMicros: input.amountMicros, reason: input.reason, requestedBy: actor.id } });
    await audit(tx, { actorId: actor.id, action: "adjustment.request", entity: "adjustment", entityId: adjustment.id, after: { userId: input.userId, amount: input.amountMicros }, reason: input.reason, origin: actor });
    return adjustment;
  });
}

export async function decideAdjustment(ctx: Context, id: string, input: { approve: boolean; note?: string }, actor: Actor): Promise<void> {
  const soloLimit = parseUsd(await ctx.settings.get("adjustments.soloLimit"));
  const adjustment = await transact(ctx, async (tx) => {
    if (!(await lockRow(tx, "financial_adjustments", id))) throw notFound("Ajustement");
    const current = await tx.financialAdjustment.findUniqueOrThrow({ where: { id } });
    if (current.status !== "PENDING_APPROVAL") throw conflict("ADJUSTMENT_CLOSED", "Cet ajustement a déjà été traité");
    if (current.userId === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas approuver un ajustement qui vous concerne", 403);
    if (input.approve && current.requestedBy === actor.id && absolute(current.amountMicros) > soloLimit) {
      throw new DomainError("SECOND_PERSON", "Au-delà de ce montant, une autre personne doit approuver", 403);
    }
    let ledgerTransactionId: string | undefined;
    if (input.approve) {
      const amount = absolute(current.amountMicros);
      const positive = current.amountMicros > 0n;
      const operation = await post(tx, {
        type: "ADJUSTMENT",
        key: `adjustment:${id}`,
        description: current.reason,
        userId: current.userId,
        actorId: actor.id,
        lines: positive ? [debit(system("ADJUSTMENTS"), amount), credit(user.available(current.userId), amount)] : [debit(user.available(current.userId), amount), credit(system("ADJUSTMENTS"), amount)],
      });
      ledgerTransactionId = operation.id;
    }
    const updated = await tx.financialAdjustment.update({
      where: { id },
      data: { status: input.approve ? "APPROVED" : "REJECTED", decidedBy: actor.id, decisionNote: input.note, decidedAt: ctx.now(), ledgerTransactionId },
    });
    await audit(tx, { actorId: actor.id, action: input.approve ? "adjustment.approve" : "adjustment.reject", entity: "adjustment", entityId: id, after: { amount: current.amountMicros }, reason: input.note, origin: actor });
    return updated;
  });
  if (input.approve) {
    await notify(ctx, {
      userId: adjustment.userId,
      type: "ADJUSTMENT_APPLIED",
      params: { amount: adjustment.amountMicros.toString(), reason: adjustment.reason },
      link: "/app/wallet",
      dedupeKey: `adjustment:${id}`,
    });
  }
}

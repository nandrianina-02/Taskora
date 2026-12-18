import type { Dispute, DisputeStatus, Prisma } from "@taskora/database";
import { parseUsd } from "@taskora/shared";
import type { disputeSchema, z } from "@taskora/validation";
import { assertOwnedFiles } from "../communication/support.js";
import { notify } from "../communication/notify.js";
import { requestAdjustment } from "../finance/adjustments.js";
import { audit, type Actor, type Context } from "../platform/context.js";
import { reference } from "../platform/crypto.js";
import { conflict, DomainError, notFound } from "../platform/errors.js";
import { enforceLimit } from "../platform/store.js";

const OPEN_STATES: DisputeStatus[] = ["OPEN", "UNDER_REVIEW"];

/**
 * Ouvre une contestation (CDC 6.1 F, 12.5). Un compte suspendu peut toujours
 * le faire : c'est la contrepartie de toute décision automatique ou humaine.
 */
export async function openDispute(ctx: Context, userId: string, input: z.output<typeof disputeSchema>): Promise<Dispute> {
  await enforceLimit(ctx.store, "dispute", userId, 8, 86_400);
  await assertOwnedFiles(ctx, userId, input.fileIds, "support");
  const target: Prisma.DisputeWhereInput =
    input.subject === "CONVERSION"
      ? { conversionId: input.conversionId }
      : input.subject === "SUBMISSION"
        ? { submissionId: input.submissionId }
        : input.subject === "WITHDRAWAL"
          ? { withdrawalId: input.withdrawalId }
          : { subject: "ACCOUNT" };
  const previous = await ctx.db.dispute.findFirst({ where: { userId, ...target }, orderBy: { createdAt: "desc" } });
  if (previous && OPEN_STATES.includes(previous.status)) throw conflict("DISPUTE_OPEN", "Une contestation est déjà en cours d'examen");
  // Une décision rendue clôt le sujet, sauf pour le compte lui-même.
  if (previous && input.subject !== "ACCOUNT") throw conflict("DISPUTE_DECIDED", "Cette contestation a déjà été tranchée");

  return ctx.db.$transaction(async (tx) => {
    if (input.subject === "CONVERSION") {
      const conversion = await tx.conversion.findFirst({ where: { id: input.conversionId, userId } });
      if (!conversion) throw notFound("Conversion");
      if (conversion.status !== "REJECTED" && conversion.status !== "REVERSED") throw conflict("NOTHING_TO_DISPUTE", "Seule une récompense refusée ou annulée peut être contestée");
      await tx.conversion.update({ where: { id: conversion.id }, data: { contested: true } });
      if (conversion.offerId) await tx.userOffer.updateMany({ where: { userId, offerId: conversion.offerId }, data: { status: "DISPUTED" } });
    }
    if (input.subject === "SUBMISSION") {
      const submission = await tx.manualSubmission.findFirst({ where: { id: input.submissionId, userId }, include: { task: true } });
      if (!submission) throw notFound("Soumission");
      if (submission.status !== "REJECTED") throw conflict("NOTHING_TO_DISPUTE", "Seule une réponse refusée peut être contestée");
      await tx.manualSubmission.update({ where: { id: submission.id }, data: { status: "CONTESTED" } });
      await tx.userOffer.updateMany({ where: { userId, offerId: submission.task.offerId }, data: { status: "DISPUTED" } });
    }
    if (input.subject === "WITHDRAWAL" && !(await tx.withdrawal.count({ where: { id: input.withdrawalId, userId } }))) throw notFound("Retrait");
    return tx.dispute.create({
      data: {
        reference: reference("LIT"),
        userId,
        subject: input.subject,
        conversionId: input.subject === "CONVERSION" ? input.conversionId : null,
        submissionId: input.subject === "SUBMISSION" ? input.submissionId : null,
        withdrawalId: input.subject === "WITHDRAWAL" ? input.withdrawalId : null,
        message: input.message,
        fileIds: input.fileIds,
      },
    });
  });
}

export async function listDisputes(ctx: Context, userId: string) {
  return ctx.db.dispute.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, reference: true, subject: true, conversionId: true, submissionId: true, withdrawalId: true, message: true, status: true, resolution: true, createdAt: true, resolvedAt: true, conversion: { select: { offerTitle: true, reference: true } } },
  });
}

export async function staffDisputes(ctx: Context, query: { page: number; perPage: number; status?: DisputeStatus }) {
  const where = { status: query.status };
  const [items, total] = await Promise.all([
    ctx.db.dispute.findMany({
      where,
      orderBy: { createdAt: "asc" },
      skip: (query.page - 1) * query.perPage,
      take: query.perPage,
      include: { user: { select: { id: true, email: true, country: true, riskLevel: true } }, conversion: { select: { id: true, reference: true, offerTitle: true, status: true, grossMicros: true, offer: { select: { rewardMicros: true } } } } },
    }),
    ctx.db.dispute.count({ where }),
  ]);
  return { items, total, page: query.page, perPage: query.perPage };
}

/**
 * Accepter une contestation ne recrée pas de conversion : le partenaire ne l'a
 * pas confirmée, l'inventer serait interdit (CDC 32). Si Taskora choisit
 * d'indemniser, c'est un ajustement, à sa charge, soumis au double contrôle.
 */
export async function decideDispute(ctx: Context, id: string, input: { decision: "UNDER_REVIEW" | "ACCEPTED" | "REJECTED"; resolution: string; compensation?: string }, actor: Actor): Promise<{ adjustmentId: string | null }> {
  const compensation = input.compensation ? parseUsd(input.compensation) : 0n;
  if (compensation > 0n && !actor.permissions.has("adjustments.request")) throw new DomainError("FORBIDDEN", "Vous ne pouvez pas proposer d'indemnisation", 403);
  const dispute = await ctx.db.$transaction(async (tx) => {
    const current = await tx.dispute.findUnique({ where: { id }, include: { conversion: true } });
    if (!current) throw notFound("Contestation");
    if (current.userId === actor.id) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas trancher votre propre contestation", 403);
    const final = input.decision !== "UNDER_REVIEW";
    const changed = await tx.dispute.updateMany({
      where: { id, status: { in: OPEN_STATES } },
      data: { status: input.decision, resolution: final ? input.resolution : undefined, handledBy: actor.id, resolvedAt: final ? ctx.now() : null },
    });
    if (changed.count === 0) throw conflict("DISPUTE_DECIDED", "Cette contestation a déjà été tranchée");
    if (final && current.conversion) {
      await tx.conversion.update({ where: { id: current.conversion.id }, data: { contested: false } });
      // Acceptée : le travail du membre est reconnu, même si l'indemnisation
      // éventuelle passe par un ajustement et non par la conversion.
      const outcome = input.decision === "ACCEPTED" ? ("COMPLETED" as const) : ("REJECTED" as const);
      if (current.conversion.offerId) await tx.userOffer.updateMany({ where: { userId: current.userId, offerId: current.conversion.offerId, status: "DISPUTED" }, data: { status: outcome } });
    }
    if (final && current.submissionId && input.decision === "REJECTED") {
      const submission = await tx.manualSubmission.findUnique({ where: { id: current.submissionId }, include: { task: true } });
      await tx.manualSubmission.updateMany({ where: { id: current.submissionId, status: "CONTESTED" }, data: { status: "REJECTED" } });
      if (submission) await tx.userOffer.updateMany({ where: { userId: current.userId, offerId: submission.task.offerId, status: "DISPUTED" }, data: { status: "REJECTED" } });
    }
    await audit(tx, { actorId: actor.id, action: "dispute.decide", entity: "dispute", entityId: id, before: { status: current.status }, after: { status: input.decision, compensation }, reason: input.resolution, origin: actor });
    return current;
  });
  if (input.decision === "UNDER_REVIEW") return { adjustmentId: null };

  // Une soumission acceptée est validée normalement : travail fait, travail payé.
  if (dispute.submissionId && input.decision === "ACCEPTED") {
    const { reviewSubmission } = await import("../tasks/tasks.js");
    await reviewSubmission(ctx, dispute.submissionId, { decision: "APPROVED" }, actor);
  }
  const adjustment =
    compensation > 0n && input.decision === "ACCEPTED" && !dispute.submissionId
      ? await requestAdjustment(ctx, { userId: dispute.userId, amountMicros: compensation, reason: `Contestation ${dispute.reference} : ${input.resolution}` }, actor)
      : null;
  await notify(ctx, {
    userId: dispute.userId,
    type: "DISPUTE_RESOLVED",
    params: { reference: dispute.reference, status: input.decision, reason: input.resolution },
    link: "/app/disputes",
    dedupeKey: `dispute:${id}`,
  });
  return { adjustmentId: adjustment?.id ?? null };
}

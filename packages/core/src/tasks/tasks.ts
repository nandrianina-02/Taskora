import type { ManualSubmission, Partner, Prisma } from "@taskora/database";
import { asLocale, formatUsd, parseUsd } from "@taskora/shared";
import type { manualTaskSchema, submissionSchema, TaskField, z } from "@taskora/validation";
import { notify } from "../communication/notify.js";
import { applyEvent } from "../conversions/process.js";
import { audit, lockRow, toJson, type Actor, type Context } from "../platform/context.js";
import { conflict, DomainError, isUniqueViolation, notFound } from "../platform/errors.js";
import { releaseReward } from "../rewards/rewards.js";

/** Missions créées par Taskora (CDC 6.1 F). Elles vivent dans le même catalogue que les autres. */
export async function internalPartner(ctx: Context): Promise<Partner> {
  const partner = await ctx.db.partner.findFirst({ where: { internal: true } });
  if (!partner) throw new Error("Partenaire interne absent : lancez les données de référence (npm run db:seed)");
  return partner;
}

type TaskInput = z.output<typeof manualTaskSchema>;

const offerData = (input: TaskInput) => ({
  categoryCode: "MICROTASK",
  title: input.titleFr,
  description: input.descriptionFr,
  requirements: input.requirements || null,
  translations: {
    fr: { title: input.titleFr, description: input.descriptionFr, instructions: input.instructionsFr },
    en: { title: input.titleEn, description: input.descriptionEn, instructions: input.instructionsEn },
  } as Prisma.InputJsonValue,
  payoutMicros: parseUsd(input.reward),
  rewardMicros: parseUsd(input.reward),
  countries: input.countries.length ? input.countries : ["*"],
  estimatedMinutes: input.estimatedMinutes,
  expiresAt: new Date(input.expiresAt),
  launchMethod: "INTERNAL" as const,
  status: input.publish ? ("ACTIVE" as const) : ("DRAFT" as const),
});

const taskData = (input: TaskInput) => ({
  instructions: input.instructionsFr,
  fields: input.fields as unknown as Prisma.InputJsonValue,
  validation: input.validation,
  expected: input.expected === undefined ? undefined : (input.expected as Prisma.InputJsonValue),
  maxPlaces: input.maxPlaces,
  proofRequired: input.proofRequired,
  reviewHours: input.reviewHours,
});

export async function createTask(ctx: Context, input: TaskInput, actor: Actor): Promise<{ id: string; offerId: string }> {
  const partner = await internalPartner(ctx);
  if (parseUsd(input.reward) <= 0n) throw new DomainError("INVALID_REWARD", "La récompense doit être positive", 422);
  const created = await ctx.db.$transaction(async (tx) => {
    const offer = await tx.offer.create({ data: { ...offerData(input), partnerId: partner.id, externalId: `task-${crypto.randomUUID()}` } });
    const task = await tx.manualTask.create({ data: { ...taskData(input), offerId: offer.id, createdBy: actor.id } });
    await audit(tx, { actorId: actor.id, action: "task.create", entity: "manual_task", entityId: task.id, after: input, origin: actor });
    return { id: task.id, offerId: offer.id };
  });
  if (input.publish) await announceTask(ctx, created.offerId);
  return created;
}

/** PostgreSQL réordonne les clés d'un champ jsonb : on compare donc une forme canonique. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export async function updateTask(ctx: Context, taskId: string, input: TaskInput, actor: Actor): Promise<void> {
  const task = await ctx.db.manualTask.findUnique({ where: { id: taskId }, include: { offer: true, _count: { select: { submissions: true } } } });
  if (!task) throw notFound("Micro-tâche");
  const reward = parseUsd(input.reward);
  // Changer les règles après coup léserait ceux qui ont déjà répondu.
  if (task._count.submissions > 0 && (reward < task.offer.rewardMicros || canonical(task.fields) !== canonical(toJson(input.fields)))) {
    throw conflict("TASK_LOCKED", "Des réponses ont déjà été reçues : le formulaire est figé et la récompense ne peut plus baisser");
  }
  if (input.maxPlaces < task.placesTaken) throw conflict("TASK_PLACES", `${task.placesTaken} places sont déjà prises`);
  await ctx.db.$transaction(async (tx) => {
    await tx.offer.update({ where: { id: task.offerId }, data: offerData(input) });
    await tx.manualTask.update({ where: { id: taskId }, data: taskData(input) });
    await audit(tx, { actorId: actor.id, action: "task.update", entity: "manual_task", entityId: taskId, before: { reward: task.offer.rewardMicros, maxPlaces: task.maxPlaces, status: task.offer.status }, after: input, origin: actor });
  });
  if (input.publish && task.offer.status === "DRAFT") await announceTask(ctx, task.offerId);
}

/** Prévient les membres actifs des pays concernés, sans dépasser mille envois par mission. */
async function announceTask(ctx: Context, offerId: string): Promise<void> {
  if (!(await ctx.settings.get("offers.notifyNew"))) return;
  const offer = await ctx.db.offer.findUniqueOrThrow({ where: { id: offerId } });
  const members = await ctx.db.user.findMany({
    where: { status: "ACTIVE", emailVerifiedAt: { not: null }, ...(offer.countries.includes("*") ? {} : { country: { in: offer.countries } }), notificationPrefs: { none: { group: "missions", inApp: false } } },
    orderBy: { lastLoginAt: "desc" },
    take: 1_000,
    select: { id: true, locale: true },
  });
  const titles = offer.translations as Record<string, { title?: string }> | null;
  await ctx.db.notification.createMany({
    data: members.map((member) => ({
      userId: member.id,
      type: "OFFER_NEW",
      params: { title: titles?.[asLocale(member.locale)]?.title ?? offer.title, amount: offer.rewardMicros.toString() },
      link: `/app/missions/${offer.id}`,
      dedupeKey: `offer-new:${offer.id}:${member.id}`,
    })),
    skipDuplicates: true,
  });
}

function checkAnswers(fields: TaskField[], answers: Record<string, unknown>): Record<string, string | string[] | boolean> {
  const clean: Record<string, string | string[] | boolean> = {};
  const fail = (id: string, message: string): never => {
    throw new DomainError("INVALID_ANSWER", message, 422, { field: id });
  };
  // Une réponse est une valeur simple ; un objet envoyé à la place deviendrait « [object Object] ».
  const text = (id: string, value: unknown): string =>
    typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : fail(id, "Réponse illisible");
  for (const field of fields) {
    const value = answers[field.id];
    const empty = value === undefined || value === "" || (Array.isArray(value) && value.length === 0) || (field.type === "checkbox" && value !== true);
    if (empty) {
      if (field.required) fail(field.id, `Réponse attendue : ${field.labelFr}`);
      continue;
    }
    switch (field.type) {
      case "checkbox":
        clean[field.id] = true;
        break;
      case "multiselect":
        if (!Array.isArray(value)) return fail(field.id, "Choix inconnu");
        clean[field.id] = value.map((item) => {
          const choice = text(field.id, item);
          return field.options.includes(choice) ? choice : fail(field.id, "Choix inconnu");
        });
        break;
      case "select": {
        const choice = text(field.id, value);
        clean[field.id] = field.options.includes(choice) ? choice : fail(field.id, "Choix inconnu");
        break;
      }
      case "number": {
        const number = text(field.id, value).trim();
        if (!/^-?\d+([.,]\d+)?$/.test(number)) fail(field.id, "Nombre attendu");
        clean[field.id] = number.replace(",", ".");
        break;
      }
      case "url": {
        const address = text(field.id, value);
        try {
          if (!/^https?:$/.test(new URL(address).protocol)) throw new Error();
        } catch {
          fail(field.id, "Adresse web attendue");
        }
        clean[field.id] = address;
        break;
      }
      default:
        clean[field.id] = text(field.id, value).trim();
    }
  }
  return clean;
}

const comparable = (value: unknown): string =>
  Array.isArray(value) ? value.map(comparable).sort().join("|") : String(value).trim().toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, " ");

export async function submitTask(ctx: Context, userId: string, offerId: string, input: z.output<typeof submissionSchema>): Promise<{ id: string; status: string }> {
  const task = await ctx.db.manualTask.findUnique({ where: { offerId }, include: { offer: true } });
  if (!task) throw notFound("Micro-tâche");
  const [mine, click] = await Promise.all([
    ctx.db.userOffer.findUnique({ where: { userId_offerId: { userId, offerId } } }),
    ctx.db.offerClick.findFirst({ where: { id: input.clickId, userId, offerId } }),
  ]);
  if (!mine || !click || mine.status === "EXPIRED") throw conflict("TASK_NOT_STARTED", "Commencez la mission avant d'envoyer votre réponse");
  if (mine.status !== "STARTED") throw conflict("TASK_SUBMITTED", "Votre réponse a déjà été envoyée");
  const answers = checkAnswers(task.fields as unknown as TaskField[], input.answers);
  const files = input.fileIds.length ? await ctx.db.storedFile.findMany({ where: { id: { in: input.fileIds }, ownerId: userId, purpose: "proof" } }) : [];
  if (files.length !== input.fileIds.length) throw new DomainError("FILE_UNKNOWN", "Pièce justificative introuvable", 422);
  if (task.proofRequired && files.length === 0) throw new DomainError("PROOF_REQUIRED", "Un justificatif est demandé pour cette mission", 422);

  let submission: ManualSubmission;
  try {
    submission = await ctx.db.$transaction(async (tx) => {
      const created = await tx.manualSubmission.create({ data: { taskId: task.id, userId, clickId: click.id, answers: answers, fileIds: input.fileIds } });
      await tx.userOffer.update({ where: { id: mine.id }, data: { status: "SUBMITTED" } });
      return created;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("TASK_SUBMITTED", "Votre réponse a déjà été envoyée");
    throw error;
  }
  if (task.validation === "AUTOMATIC") {
    const expected = (task.expected ?? {}) as Record<string, unknown>;
    const correct = Object.entries(expected).every(([key, value]) => comparable(answers[key] ?? "") === comparable(value));
    await reviewSubmission(ctx, submission.id, correct ? { decision: "APPROVED" } : { decision: "REJECTED", reason: "Les réponses de contrôle ne correspondent pas." }, null);
    return { id: submission.id, status: correct ? "APPROVED" : "REJECTED" };
  }
  return { id: submission.id, status: "SUBMITTED" };
}

export async function reviewSubmission(ctx: Context, id: string, input: { decision: "APPROVED" | "REJECTED"; reason?: string }, actor: Actor | null): Promise<void> {
  const submission = await ctx.db.$transaction(async (tx) => {
    const row = await tx.manualSubmission.findUnique({ where: { id }, include: { task: { include: { offer: { include: { partner: true } } } }, user: { select: { locale: true } } } });
    if (!row) throw notFound("Soumission");
    if (actor && actor.id === row.userId) throw new DomainError("SELF_REVIEW", "Vous ne pouvez pas examiner votre propre travail", 403);
    // La mise à jour conditionnelle tranche entre deux examinateurs simultanés.
    const changed = await tx.manualSubmission.updateMany({
      where: { id, status: { in: ["SUBMITTED", "CONTESTED"] } },
      data: { status: input.decision, rejectionReason: input.decision === "REJECTED" ? input.reason : null, reviewedBy: actor?.id, reviewedAt: ctx.now() },
    });
    if (changed.count === 0) throw conflict("SUBMISSION_CLOSED", "Cette soumission a déjà été examinée");
    if (input.decision === "REJECTED") {
      await tx.userOffer.updateMany({ where: { userId: row.userId, offerId: row.task.offerId }, data: { status: "REJECTED" } });
      if (row.status === "SUBMITTED") await tx.manualTask.updateMany({ where: { id: row.taskId, placesTaken: { gt: 0 } }, data: { placesTaken: { decrement: 1 } } });
    }
    if (actor) await audit(tx, { actorId: actor.id, action: "submission.review", entity: "manual_submission", entityId: id, before: { status: row.status }, after: { status: input.decision }, reason: input.reason, origin: actor });
    return row;
  });
  const { offer } = submission.task;
  const title = (offer.translations as Record<string, { title?: string }> | null)?.[asLocale(submission.user.locale)]?.title ?? offer.title;

  if (input.decision === "REJECTED") {
    await notify(ctx, { userId: submission.userId, type: "SUBMISSION_REJECTED", params: { title, reason: input.reason ?? "" }, link: "/app/history", dedupeKey: `submission-rejected:${id}:${Date.now()}` });
    return;
  }
  const outcome = await applyEvent(
    ctx,
    offer.partner,
    { eventId: `task:${id}`, externalId: `task:${id}`, clickId: submission.clickId ?? undefined, offerExternalId: offer.externalId, offerName: title, kind: "COMPLETE", outcome: "APPROVED", grossMicros: offer.payoutMicros, occurredAt: submission.createdAt },
    null,
  );
  if (!outcome.conversionId) throw new Error(`Soumission ${id} validée sans conversion : ${outcome.ignored}`);
  await ctx.db.manualSubmission.update({ where: { id }, data: { conversionId: outcome.conversionId } });
  const reward = await ctx.db.reward.findUnique({ where: { conversionId: outcome.conversionId } });
  // Une personne a vérifié le travail : le délai de prudence n'a plus d'objet.
  // Mais un gain mis en examen par l'antifraude ne se libère que sur décision
  // de quelqu'un qui peut trancher une conversion : le support examine les
  // justificatifs, il ne lève pas un doute de fraude (CDC 2.4, 12).
  const clearsReview = actor?.permissions.has("conversions.manage") ?? false;
  if (reward && (reward.status === "PENDING" || clearsReview)) await releaseReward(ctx, reward.id, actor?.id ?? null);
}

/** Vide-ordures des brouillons et rappel des délais d'examen dépassés. */
export async function overdueSubmissions(ctx: Context): Promise<{ overdue: number; amount: string }> {
  const waiting = await ctx.db.manualSubmission.findMany({ where: { status: { in: ["SUBMITTED", "CONTESTED"] } }, include: { task: { include: { offer: true } } } });
  const late = waiting.filter((item) => item.createdAt.getTime() + item.task.reviewHours * 3_600_000 < ctx.now().getTime());
  return { overdue: late.length, amount: formatUsd(late.reduce((sum, item) => sum + item.task.offer.rewardMicros, 0n)) };
}

export async function closeTask(ctx: Context, taskId: string, status: "ACTIVE" | "PAUSED", actor: Actor): Promise<void> {
  await ctx.db.$transaction(async (tx) => {
    if (!(await lockRow(tx, "manual_tasks", taskId))) throw notFound("Micro-tâche");
    const task = await tx.manualTask.findUniqueOrThrow({ where: { id: taskId } });
    await tx.offer.update({ where: { id: task.offerId }, data: { status } });
    await audit(tx, { actorId: actor.id, action: "task.status", entity: "manual_task", entityId: taskId, after: { status }, origin: actor });
  });
}

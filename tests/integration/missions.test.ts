import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { adjustments, catalog, conversions, credentials, disputes, ledger, partners, support, system, tasks, type Actor, type DomainError } from "@taskora/core";
import { md5 } from "@taskora/partner-engine";
import type { Partner, User } from "@taskora/database";
import { manualTaskSchema, offersQuery } from "@taskora/validation";
import { createMember, createSandboxPartner, createStaff, earn, origin, quiet, sendPostback, superActor, testContext, type TestContext } from "../support/context.ts";

let ctx: TestContext;
let partner: Partner;
let admin: Actor;
let second: Actor;
let agent: Actor;

before(async () => {
  ctx = await testContext();
  partner = await createSandboxPartner(ctx);
  admin = await createStaff(ctx);
  second = await createStaff(ctx);
  agent = await createStaff(ctx, "SUPPORT");
});
after(async () => {
  assert.deepEqual(await ledger.checkIntegrity(ctx.db), []);
  await quiet(ctx);
});

const code = (error: unknown) => (error as DomainError).code;
const funds = (user: User) => ledger.balances(ctx.db, user.id);
const viewer = (user: User) => ({ user, staff: false });
const list = (user: User) => catalog.listOffers(ctx, viewer(user), offersQuery.parse({ perPage: 50 }), "fr");

async function settings(values: Record<string, unknown>): Promise<void> {
  await system.updateSettings(ctx, { values, reason: "Réglage du scénario de test" }, superActor(admin.id));
}

/** Démarre une mission puis vieillit le clic, pour ne pas déclencher le contrôle de vitesse. */
async function begin(user: User, offerId: string) {
  const launch = await catalog.startOffer(ctx, viewer(user), offerId, origin(), "fr");
  await ctx.db.offerClick.update({ where: { id: launch.clickId }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
  return launch;
}

function task(overrides: Record<string, unknown> = {}) {
  return manualTaskSchema.parse({
    titleFr: "Relever un horaire de bus",
    titleEn: "Note a bus timetable",
    descriptionFr: "Indiquer l'heure du premier bus de la ligne 4.",
    descriptionEn: "Give the time of the first bus on line 4.",
    instructionsFr: "Rendez-vous à l'arrêt et relevez l'horaire affiché.",
    instructionsEn: "Go to the stop and note the posted timetable.",
    reward: "0.50",
    estimatedMinutes: 10,
    maxPlaces: 2,
    expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    fields: [{ id: "capitale", type: "text", labelFr: "Capitale", labelEn: "Capital" }],
    publish: true,
    ...overrides,
  });
}

// --- Catalogue ---------------------------------------------------------------

test("une mission réservée à un pays n'est ni montrée ni lançable ailleurs (CDC 32)", async () => {
  const malagasy = await createMember(ctx);
  const french = await createMember(ctx, { country: "FR" });
  const mine = (await list(malagasy)).items.map((item) => item.title);
  const theirs = (await list(french)).items.map((item) => item.title);
  assert.ok(mine.includes("Enquête sur les transports"));
  assert.ok(!mine.includes("Réservé à la France"));
  assert.ok(theirs.includes("Réservé à la France"));

  const reserved = await ctx.db.offer.findFirstOrThrow({ where: { partnerId: partner.id, externalId: "france-1" } });
  await assert.rejects(catalog.startOffer(ctx, viewer(malagasy), reserved.id, origin(), "fr"), (error) => code(error) === "OFFER_UNAVAILABLE");
  await assert.rejects(catalog.getOffer(ctx, viewer(malagasy), reserved.id, "fr"));
});

test("un pays fermé n'affiche plus aucune mission", async () => {
  const french = await createMember(ctx, { country: "FR" });
  await system.updateCountry(ctx, "FR", { enabled: false }, admin);
  try {
    const result = await list(french);
    assert.equal(result.countryOpen, false);
    assert.equal(result.items.length, 0);
  } finally {
    await system.updateCountry(ctx, "FR", { enabled: true }, admin);
  }
});

test("une mission terminée quitte la liste mais reste dans l'historique", async () => {
  const member = await createMember(ctx);
  await earn(ctx, member, "1");
  const titles = (await list(member)).items.map((item) => item.title);
  assert.ok(!titles.includes("Enquête sur les transports"));
  const history = await catalog.missionHistory(ctx, member.id, { page: 1, perPage: 20 }, "fr");
  assert.ok(history.items.length >= 1);
});

// --- Micro-tâches ------------------------------------------------------------

test("micro-tâche à validation automatique : bonne réponse payée, mauvaise refusée et place rendue", async () => {
  const created = await tasks.createTask(ctx, task({ validation: "AUTOMATIC", expected: { capitale: "Antananarivo" } }), admin);
  const [good, wrong, third, fourth] = [await createMember(ctx), await createMember(ctx), await createMember(ctx), await createMember(ctx)];

  const first = await begin(good, created.offerId);
  // Casse, accents et espaces ne comptent pas.
  const approved = await tasks.submitTask(ctx, good.id, created.offerId, { clickId: first.clickId, answers: { capitale: "  ANTANANARIVO " }, fileIds: [] });
  assert.equal(approved.status, "APPROVED");
  await ctx.queue.idle();
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { userId: good.id } });
  assert.equal(reward.status, "AVAILABLE");
  assert.equal((await funds(good)).available, reward.userMicros);

  const attempt = await begin(wrong, created.offerId);
  const rejected = await tasks.submitTask(ctx, wrong.id, created.offerId, { clickId: attempt.clickId, answers: { capitale: "Toamasina" }, fileIds: [] });
  assert.equal(rejected.status, "REJECTED");
  assert.equal((await funds(wrong)).available, 0n);

  // Deux places : la réponse refusée a libéré la sienne.
  await begin(third, created.offerId);
  await assert.rejects(begin(fourth, created.offerId), (error) => code(error) === "TASK_FULL");

  // Une seconde réponse sur la même mission est refusée.
  await assert.rejects(tasks.submitTask(ctx, good.id, created.offerId, { clickId: first.clickId, answers: { capitale: "Antananarivo" }, fileIds: [] }), (error) => code(error) === "TASK_SUBMITTED");
});

test("un formulaire figé ne peut plus baisser sa récompense", async () => {
  const created = await tasks.createTask(ctx, task(), admin);
  const member = await createMember(ctx);
  const launch = await begin(member, created.offerId);
  await tasks.submitTask(ctx, member.id, created.offerId, { clickId: launch.clickId, answers: { capitale: "Antsirabe" }, fileIds: [] });
  await assert.rejects(tasks.updateTask(ctx, created.id, task({ reward: "0.20" }), admin), (error) => code(error) === "TASK_LOCKED");
  await tasks.updateTask(ctx, created.id, task({ reward: "0.60" }), admin);
});

test("validation manuelle, refus motivé, contestation acceptée : le travail est payé", async () => {
  const created = await tasks.createTask(ctx, task({ maxPlaces: 10 }), admin);
  const member = await createMember(ctx);
  const launch = await begin(member, created.offerId);
  const submission = await tasks.submitTask(ctx, member.id, created.offerId, { clickId: launch.clickId, answers: { capitale: "Mahajanga" }, fileIds: [] });
  assert.equal(submission.status, "SUBMITTED");

  await assert.rejects(tasks.reviewSubmission(ctx, submission.id, { decision: "APPROVED" }, superActor(member.id)), (error) => code(error) === "SELF_REVIEW");
  await tasks.reviewSubmission(ctx, submission.id, { decision: "REJECTED", reason: "Horaire illisible sur la photo." }, agent);
  await assert.rejects(tasks.reviewSubmission(ctx, submission.id, { decision: "APPROVED" }, admin), (error) => code(error) === "SUBMISSION_CLOSED");

  const dispute = await disputes.openDispute(ctx, member.id, { subject: "SUBMISSION", submissionId: submission.id, message: "L'horaire est bien lisible, voici le détail.", fileIds: [] });
  await assert.rejects(disputes.openDispute(ctx, member.id, { subject: "SUBMISSION", submissionId: submission.id, message: "Je relance ma contestation ici.", fileIds: [] }), (error) => code(error) === "DISPUTE_OPEN");
  await disputes.decideDispute(ctx, dispute.id, { decision: "ACCEPTED", resolution: "Horaire vérifié sur place." }, agent);
  await ctx.queue.idle();

  const paid = await ctx.db.manualSubmission.findUniqueOrThrow({ where: { id: submission.id } });
  assert.equal(paid.status, "APPROVED");
  assert.ok((await funds(member)).available > 0n);
  assert.ok(await ctx.db.notification.count({ where: { userId: member.id, type: "DISPUTE_RESOLVED" } }));
  await assert.rejects(disputes.openDispute(ctx, member.id, { subject: "SUBMISSION", submissionId: submission.id, message: "Encore une fois la même chose.", fileIds: [] }), (error) => code(error) === "DISPUTE_DECIDED");
});

// --- Contestation d'une conversion -------------------------------------------

test("une conversion refusée n'est jamais recréée : l'indemnisation passe par un ajustement à deux", async () => {
  const member = await createMember(ctx);
  const offer = await ctx.db.offer.findFirstOrThrow({ where: { partnerId: partner.id, externalId: "enquete-1" } });
  const launch = await begin(member, offer.id);
  const tx = randomUUID();
  await sendPostback(ctx, { tx, user: await credentials.partnerUserRef(ctx, partner.id, member.id), click: launch.clickId, offer: "enquete-1", usd: "1", status: "rejected" });
  const conversion = await ctx.db.conversion.findFirstOrThrow({ where: { externalId: tx } });
  assert.equal(conversion.status, "REJECTED");

  const dispute = await disputes.openDispute(ctx, member.id, { subject: "CONVERSION", conversionId: conversion.id, message: "J'ai bien terminé l'enquête jusqu'au bout.", fileIds: [] });
  // Le support tranche, mais ne propose pas d'argent (CDC 2.4).
  await assert.rejects(disputes.decideDispute(ctx, dispute.id, { decision: "ACCEPTED", resolution: "Geste commercial.", compensation: "0.40" }, agent), (error) => code(error) === "FORBIDDEN");
  const decided = await disputes.decideDispute(ctx, dispute.id, { decision: "ACCEPTED", resolution: "Geste commercial.", compensation: "0.40" }, second);
  assert.ok(decided.adjustmentId);

  // Rien n'est crédité tant que l'ajustement n'est pas approuvé.
  assert.equal((await funds(member)).available, 0n);
  assert.equal((await ctx.db.conversion.findUniqueOrThrow({ where: { id: conversion.id } })).status, "REJECTED");
  await adjustments.decideAdjustment(ctx, decided.adjustmentId ?? "", { approve: true }, admin);
  assert.equal((await funds(member)).available, 400_000n);
});

// --- Parrainage --------------------------------------------------------------

test("parrainage : aucun bonus à l'inscription, bonus après une activité validée du filleul (CDC 13)", async () => {
  const sponsor = await createMember(ctx);
  const code = (await ctx.db.referralCode.findUniqueOrThrow({ where: { userId: sponsor.id } })).code;
  const referee = await createMember(ctx, { referralCode: code });
  const link = await ctx.db.referral.findUniqueOrThrow({ where: { refereeId: referee.id } });
  assert.equal(link.status, "REGISTERED");
  assert.equal((await funds(sponsor)).available, 0n);

  await settings({ "referral.minEarned": "0.50", "referral.minMissions": 1 });
  try {
    await earn(ctx, referee, "1");
  } finally {
    await settings({ "referral.minEarned": "2.00", "referral.minMissions": 3 });
  }
  assert.equal((await ctx.db.referral.findUniqueOrThrow({ where: { refereeId: referee.id } })).status, "QUALIFIED");
  // 5 % des 0,65 USD validés du filleul, pris sur la commission de Taskora.
  assert.equal((await funds(sponsor)).available, 32_500n);
  assert.equal((await funds(referee)).available, 650_000n);
});

test("un parrainage depuis le même appareil est écarté et signalé", async () => {
  const device = randomUUID();
  const sponsor = await createMember(ctx, { deviceId: device });
  const code = (await ctx.db.referralCode.findUniqueOrThrow({ where: { userId: sponsor.id } })).code;
  const twin = await createMember(ctx, { referralCode: code, deviceId: device });
  const link = await ctx.db.referral.findUniqueOrThrow({ where: { refereeId: twin.id } });
  assert.equal(link.status, "REJECTED");
  assert.equal(link.reason, "SAME_DEVICE");
  assert.equal(await ctx.db.fraudEvent.count({ where: { userId: sponsor.id, type: "SELF_REFERRAL" } }), 1);
});

// --- Support -----------------------------------------------------------------

test("une demande d'assistance n'est lisible que par son auteur, et les notes internes restent internes", async () => {
  const member = await createMember(ctx);
  const other = await createMember(ctx);
  const ticket = await support.createTicket(ctx, member.id, { category: "MISSION_NOT_CREDITED", subject: "Enquête non créditée", message: "J'ai terminé l'enquête hier soir et rien n'apparaît.", fileIds: [] });
  await support.staffReply(ctx, ticket.id, { message: "Vérifier le clic côté partenaire.", fileIds: [], internal: true }, agent);
  await support.staffReply(ctx, ticket.id, { message: "Nous avons relancé le partenaire.", fileIds: [], internal: false }, agent);

  const seen = await support.readTicket(ctx, member.id, ticket.id);
  assert.deepEqual(seen.messages.map((message) => message.internal), [false, false]);
  assert.equal(seen.messages.length, 2);
  await assert.rejects(support.readTicket(ctx, other.id, ticket.id));
  await assert.rejects(support.replyTicket(ctx, other.id, ticket.id, { message: "Intrusion", fileIds: [] }));
});

// --- Réglages et pages publiques ---------------------------------------------

test("les réglages financiers exigent leur propre permission", async () => {
  const limited: Actor = { ...admin, permissions: new Set([...admin.permissions].filter((item) => item !== "settings.financial")) };
  await assert.rejects(system.updateSettings(ctx, { values: { "referral.fixed": "5.00" }, reason: "Tentative sans droit" }, limited), (error) => code(error) === "FORBIDDEN");
  const done = await system.updateSettings(ctx, { values: { "platform.statsMinimum": 150 }, reason: "Seuil relevé" }, limited);
  assert.deepEqual(done.changed, ["platform.statsMinimum"]);
  await system.updateSettings(ctx, { values: { "platform.statsMinimum": 100 }, reason: "Seuil rétabli" }, limited);
  assert.ok(await ctx.db.auditLog.count({ where: { action: "settings.update", actorId: admin.id } }));
});

test("les pages légales reprennent l'identité de l'exploitant, ou signalent qu'elle manque", async () => {
  const empty = await system.publishedPage(ctx, "terms", "fr");
  assert.ok(empty.body.includes("[à compléter par l'exploitant]"));
  assert.ok(!empty.body.includes("{{"));
  await settings({ "platform.legalName": "Exploitant de test SARL" });
  try {
    const filled = await system.publishedPage(ctx, "terms", "en");
    assert.ok(filled.body.includes("Exploitant de test SARL"));
  } finally {
    await settings({ "platform.legalName": "" });
  }
  await assert.rejects(system.publishedPage(ctx, "inexistante", "fr"));
});

test("un partenaire sans service à interroger s'active sur preuve signée et avec ses adresses d'envoi", async () => {
  // Texte signé volontairement incomplet : ni la transaction ni le montant.
  const settings = { wallUrl: "https://reseau.example/mur?u={USER_ID}", wallTitle: "Mur d'essai", signatureMode: "md5", signatureParam: "sig", signatureTemplate: "{uid}{secret}", paramTransaction: "tx", paramUser: "uid", paramPayout: "usd", ackBody: "OK" };
  const created = await partners.createPartner(ctx, { slug: "reseau-essai", adapter: "configurable", name: "Réseau d'essai", syncIntervalMinutes: 60, holdDays: 7, allCountries: true, countries: [], categories: ["SPONSORED"], allowedIps: [], settings }, admin);
  await partners.setCredentials(ctx, created.id, { secret: "cle-essai" }, admin);
  await partners.setPartnerStatus(ctx, created.id, "TESTING", "Essais", admin);
  const tested = await partners.testPartner(ctx, created.id);
  assert.equal(tested.verified, false);
  assert.equal((await ctx.db.partner.findUniqueOrThrow({ where: { id: created.id } })).connectionStatus, "UNKNOWN");
  await assert.rejects(partners.setPartnerStatus(ctx, created.id, "ACTIVE", "Mise en service", admin), { code: "PARTNER_UNTESTED" });

  const query = { tx: "essai-1", uid: "inconnu", usd: "0.10", sig: md5("inconnucle-essai") };
  const answer = await conversions.receiveWebhook(ctx, { slug: "reseau-essai", method: "GET", rawQuery: `?${new URLSearchParams(query).toString()}`, query, headers: {}, rawBody: "", ip: "198.51.100.7" });
  assert.equal(answer.body, "OK", "la réponse attendue par le partenaire est renvoyée");
  await ctx.queue.idle();
  await assert.rejects(partners.setPartnerStatus(ctx, created.id, "ACTIVE", "Mise en service", admin), { code: "SENDERS_REQUIRED" });

  await partners.updatePartner(ctx, created.id, { allowedIps: ["198.51.100.0/24"] }, admin);
  await partners.setPartnerStatus(ctx, created.id, "ACTIVE", "Mise en service", admin);
  await assert.rejects(partners.updatePartner(ctx, created.id, { allowedIps: [] }, admin), { code: "SENDERS_REQUIRED" });
  const detail = await partners.partnerDetail(ctx, created.id);
  assert.deepEqual(detail.unsignedFields, ["transaction", "amount"]);
  assert.equal(detail.signedTest, true);
  assert.match(detail.callbackUrl, /\?tx=\{tx\}&uid=\{uid\}&usd=\{usd\}&sig=\{sig\}$/);
});

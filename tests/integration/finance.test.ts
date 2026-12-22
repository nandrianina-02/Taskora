import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { adjustments, auth, catalog, conversions, credentials, jobs, ledger, lists, messages, payouts, rewards, treasury, wallet, withdrawals, type Actor } from "@taskora/core";
import type { Partner, User } from "@taskora/database";
import { parseUsd } from "@taskora/shared";
import { createMember, createSandboxPartner, createStaff, earn, openChannel, origin, quiet, sendPostback, superActor, testContext, type TestContext } from "../support/context.ts";

let ctx: TestContext;
let partner: Partner;
let admin: Actor;
let second: Actor;

before(async () => {
  ctx = await testContext();
  partner = await createSandboxPartner(ctx);
  admin = await createStaff(ctx);
  second = await createStaff(ctx);
  await openChannel(ctx, "MVOLA");
});
beforeEach(() => ctx.clock.reset());
after(async () => {
  // Quoi qu'aient fait les tests précédents, le registre doit rester juste.
  assert.deepEqual(await ledger.checkIntegrity(ctx.db), []);
  await quiet(ctx);
});

const funds = (user: User) => ledger.balances(ctx.db, user.id);

async function startSurvey(user: User) {
  const offer = await ctx.db.offer.findFirstOrThrow({ where: { partnerId: partner.id, externalId: "enquete-1" } });
  await catalog.startOffer(ctx, { user, staff: false }, offer.id, origin(), "fr");
  const click = await ctx.db.offerClick.findFirstOrThrow({ where: { userId: user.id }, orderBy: { createdAt: "desc" } });
  await ctx.db.offerClick.update({ where: { id: click.id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
  return { offer, click, ref: await credentials.partnerUserRef(ctx, partner.id, user.id) };
}

async function method(user: User, number: string) {
  const created = await withdrawals.addMethod(ctx, user, { channelCode: "MVOLA", holderName: "Soa Rakoto", destination: number, isPrimary: true, password: "un-mot-de-passe-long" }, origin());
  await ctx.db.withdrawalMethod.update({ where: { id: created.id }, data: { usableFrom: new Date(Date.now() - 1000) } });
  return created.id;
}
// Le dernier chiffre choisit l'issue : 1 échec, 2 issue inconnue, 3 envoyé, autre succès.
let line = 1000;
const number = (last: number) => `034 12 ${String(line++).slice(0, 4).replace(/(\d{3})(\d)/, "$1 $2")}${last}`;

test("conversion, délai, crédit, retrait, paiement : la chaîne complète", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  const tx = randomUUID();
  const answer = await sendPostback(ctx, { tx, user: ref, click: click.id, offer: "enquete-1", usd: "5.00" });
  assert.equal(answer.status, 200);

  assert.deepEqual(await funds(user), { available: 0n, pending: 3_250_000n, locked: 0n });
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(reward.status, "PENDING");
  assert.equal(reward.commissionMicros, 1_250_000n);
  assert.equal(reward.reserveMicros, 500_000n);

  await jobs.runScheduled(ctx, "rewards.release", { force: true });
  assert.equal((await funds(user)).available, 0n, "rien n'est libéré avant la fin du délai");
  ctx.clock.advance(8);
  await jobs.runScheduled(ctx, "rewards.release", { force: true });
  assert.deepEqual(await funds(user), { available: 3_250_000n, pending: 0n, locked: 0n });
  ctx.clock.reset();

  const methodId = await method(user, number(5));
  const quote = await withdrawals.quoteWithdrawal(ctx, user, { methodId, amount: "3.00" });
  assert.deepEqual(quote.blockers, []);
  assert.equal(quote.feeMicros, 130_000n);
  assert.equal(quote.payoutAmount, "12916", "2,87 USD à 4500,5, arrondi à l'ariary inférieur");

  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId, amount: "3.00", clientKey: randomUUID() }, origin());
  assert.equal(withdrawal.status, "REQUESTED");
  assert.deepEqual(await funds(user), { available: 250_000n, pending: 0n, locked: 3_000_000n });

  await payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin);
  await ctx.queue.idle();
  const paid = await ctx.db.withdrawal.findUniqueOrThrow({ where: { id: withdrawal.id }, include: { payments: true, events: true } });
  assert.equal(paid.status, "PAID");
  assert.equal(paid.payments.length, 1);
  assert.deepEqual(await funds(user), { available: 250_000n, pending: 0n, locked: 0n });
  const types = (await ctx.db.notification.findMany({ where: { userId: user.id } })).map((item) => item.type);
  for (const type of ["REWARD_PENDING", "REWARD_AVAILABLE", "WITHDRAWAL_REQUESTED", "WITHDRAWAL_PAID"]) assert.ok(types.includes(type), type);

  const summary = await wallet.walletSummary(ctx, user.id);
  assert.equal(summary.earnedMicros, 3_250_000n);
  assert.equal(summary.withdrawnMicros, 3_000_000n);
  assert.equal(summary.earnedMicros - summary.withdrawnMicros, summary.availableMicros);
});

test("la même notification envoyée vingt fois ne crédite qu'une fois", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  const params = { tx: randomUUID(), user: ref, click: click.id, offer: "enquete-1", usd: "1.00" };
  await Promise.all(Array.from({ length: 20 }, () => sendPostback(ctx, params)));
  await sendPostback(ctx, { ...params, event: "autre-evenement" });
  assert.equal(await ctx.db.conversion.count({ where: { userId: user.id } }), 1);
  assert.equal((await funds(user)).pending, 650_000n);
  // Le dernier envoi porte un autre évènement sur la même transaction : il a sa propre ligne,
  // qu'il faut écarter, sinon la recherche tombe au hasard sur l'une ou l'autre.
  const event = await ctx.db.webhookEvent.findFirstOrThrow({ where: { url: { contains: params.tx }, NOT: { url: { contains: "autre-evenement" } } } });
  assert.equal(event.duplicates, 19);
});

test("une récompense libérée dix fois en parallèle n'est créditée qu'une fois", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  await sendPostback(ctx, { tx: randomUUID(), user: ref, click: click.id, offer: "enquete-1", usd: "1.00" });
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { userId: user.id } });
  await Promise.all(Array.from({ length: 10 }, () => rewards.releaseReward(ctx, reward.id)));
  assert.deepEqual(await funds(user), { available: 650_000n, pending: 0n, locked: 0n });
});

test("une signature fausse est enregistrée, refusée, et ne crédite rien", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  const params = { tx: randomUUID(), user: ref, click: click.id, offer: "enquete-1", usd: "900.00" };
  const answer = await sendPostback(ctx, params, "mauvais-secret");
  assert.ok(answer.status >= 400);
  assert.equal(await ctx.db.conversion.count({ where: { userId: user.id } }), 0);
  assert.equal((await ctx.db.webhookEvent.findFirstOrThrow({ where: { url: { contains: params.tx } } })).status, "REJECTED");
  // Le faux message n'empêche pas le vrai de passer ensuite.
  await sendPostback(ctx, { ...params, usd: "1.00" });
  assert.equal((await funds(user)).pending, 650_000n);
});

test("annulation avant validation : l'écriture inverse solde tout", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  const tx = randomUUID();
  await sendPostback(ctx, { tx, user: ref, click: click.id, offer: "enquete-1", usd: "1.00" });
  await sendPostback(ctx, { tx, user: ref, usd: "1.00", status: "reversed" });
  await sendPostback(ctx, { tx, user: ref, usd: "1.00", status: "reversed", event: "rejoue" });
  assert.deepEqual(await funds(user), { available: 0n, pending: 0n, locked: 0n });
  const operations = await ctx.db.ledgerTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(operations.map((item) => item.type), ["REWARD_HOLD", "REWARD_CANCEL"]);
  ctx.clock.advance(30);
  await jobs.runScheduled(ctx, "rewards.release", { force: true });
  assert.equal((await funds(user)).available, 0n);
});

test("annulation après retrait : solde négatif justifié, compensé par le gain suivant", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  const tx = randomUUID();
  await sendPostback(ctx, { tx, user: ref, click: click.id, offer: "enquete-1", usd: "10.00" });
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { userId: user.id } });
  await rewards.releaseReward(ctx, reward.id);
  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: await method(user, number(5)), amount: "6.50", clientKey: randomUUID() }, origin());
  await payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin);
  await ctx.queue.idle();
  await sendPostback(ctx, { tx, user: ref, usd: "10.00", status: "reversed" });
  assert.equal((await funds(user)).available, -6_500_000n);
  assert.equal((await ctx.db.rewardReversal.findFirstOrThrow({ where: { rewardId: reward.id } })).leftNegativeMicros, 6_500_000n);
  // Dans cet état, aucun nouveau retrait n'est possible.
  await assert.rejects(withdrawals.requestWithdrawal(ctx, user, { methodId: withdrawal.methodId, amount: "1.00", clientKey: randomUUID() }, origin()), { code: "INSUFFICIENT_FUNDS" });
  await earn(ctx, user, "20.00");
  assert.equal((await funds(user)).available, 6_500_000n);
});

test("annulation partielle d'un partenaire", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  const tx = randomUUID();
  await sendPostback(ctx, { tx, user: ref, click: click.id, offer: "enquete-1", usd: "2.00" });
  await sendPostback(ctx, { tx: randomUUID(), ref: tx, user: ref, usd: "-0.50", status: "adjusted" });
  assert.equal((await funds(user)).pending, 975_000n);
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { userId: user.id } });
  await rewards.releaseReward(ctx, reward.id);
  assert.equal((await funds(user)).available, 975_000n);
});

test("deux demandes simultanées ne dépassent jamais le solde", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "10.00");
  const methodId = await method(user, number(5));
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => withdrawals.requestWithdrawal(ctx, user, { methodId, amount: "5.00", clientKey: randomUUID() }, origin())));
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.deepEqual(await funds(user), { available: 1_500_000n, pending: 0n, locked: 5_000_000n });
});

test("un double clic renvoie la même demande", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "10.00");
  const input = { methodId: await method(user, number(5)), amount: "2.00", clientKey: randomUUID() };
  const results = await Promise.all(Array.from({ length: 5 }, () => withdrawals.requestWithdrawal(ctx, user, input, origin())));
  assert.equal(new Set(results.map((item) => item.id)).size, 1);
  assert.equal((await funds(user)).locked, 2_000_000n);
});

test("un paiement refusé rend les fonds, frais compris", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "10.00");
  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: await method(user, number(1)), amount: "5.00", clientKey: randomUUID() }, origin());
  await payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin);
  await ctx.queue.idle();
  assert.equal((await ctx.db.withdrawal.findUniqueOrThrow({ where: { id: withdrawal.id } })).status, "FAILED");
  assert.deepEqual(await funds(user), { available: 6_500_000n, pending: 0n, locked: 0n });
  assert.ok(await ctx.db.notification.findFirst({ where: { userId: user.id, type: "WITHDRAWAL_FAILED" } }));
});

test("une issue inconnue bloque toute nouvelle tentative jusqu'à vérification", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "10.00");
  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: await method(user, number(2)), amount: "5.00", clientKey: randomUUID() }, origin());
  await payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin);
  await ctx.queue.idle();
  assert.equal((await ctx.db.paymentTransaction.findFirstOrThrow({ where: { withdrawalId: withdrawal.id } })).status, "UNKNOWN");
  await Promise.all(Array.from({ length: 5 }, () => payouts.sendPayout(ctx, withdrawal.id)));
  assert.equal(await ctx.db.paymentTransaction.count({ where: { withdrawalId: withdrawal.id } }), 1);
  assert.equal((await funds(user)).locked, 5_000_000n, "les fonds restent réservés");
  ctx.clock.advance(0.01);
  await jobs.runScheduled(ctx, "payouts.reconcile", { force: true });
  assert.equal((await ctx.db.withdrawal.findUniqueOrThrow({ where: { id: withdrawal.id } })).status, "PAID");
  assert.deepEqual(await funds(user), { available: 1_500_000n, pending: 0n, locked: 0n });
});

test("un retrait transmis huit fois en parallèle n'est payé qu'une fois", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "10.00");
  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: await method(user, number(5)), amount: "5.00", clientKey: randomUUID() }, origin());
  await ctx.db.withdrawal.update({ where: { id: withdrawal.id }, data: { status: "APPROVED", approvedAt: new Date() } });
  await Promise.all(Array.from({ length: 8 }, () => payouts.sendPayout(ctx, withdrawal.id)));
  assert.equal(await ctx.db.paymentTransaction.count({ where: { withdrawalId: withdrawal.id, status: "SUCCEEDED" } }), 1);
  assert.equal(await ctx.db.ledgerTransaction.count({ where: { withdrawalId: withdrawal.id, type: "WITHDRAWAL_PAYMENT" } }), 1);
});

test("annuler un retrait rend les fonds, une seule fois", async () => {
  const user = await createMember(ctx);
  const other = await createMember(ctx);
  await earn(ctx, user, "10.00");
  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: await method(user, number(5)), amount: "5.00", clientKey: randomUUID() }, origin());
  await assert.rejects(payouts.cancelWithdrawal(ctx, other.id, withdrawal.id, origin()), { code: "NOT_FOUND" });
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => payouts.cancelWithdrawal(ctx, user.id, withdrawal.id, origin())));
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  assert.deepEqual(await funds(user), { available: 6_500_000n, pending: 0n, locked: 0n });
  await assert.rejects(payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin), { code: "WITHDRAWAL_CLOSED" });
});

test("paiement manuel : référence exigée et jamais réutilisée", async () => {
  await openChannel(ctx, "ORANGE_MONEY", { automatic: false });
  const ids: string[] = [];
  for (const last of ["1234501", "1234502"]) {
    const user = await createMember(ctx);
    await earn(ctx, user, "10.00");
    const created = await withdrawals.addMethod(ctx, user, { channelCode: "ORANGE_MONEY", holderName: "Soa", destination: `032${last}`, isPrimary: true, password: "un-mot-de-passe-long" }, origin());
    await ctx.db.withdrawalMethod.update({ where: { id: created.id }, data: { usableFrom: new Date(0) } });
    const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: created.id, amount: "5.00", clientKey: randomUUID() }, origin());
    await payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin);
    ids.push(withdrawal.id);
  }
  await ctx.queue.idle();
  await assert.rejects(payouts.recordManualPayment(ctx, ids[0], { outcome: "SUCCEEDED", cost: "0" }, admin), { code: "REFERENCE_REQUIRED" });
  await payouts.recordManualPayment(ctx, ids[0], { outcome: "SUCCEEDED", providerRef: "OM-778", cost: "0.05" }, admin);
  await assert.rejects(payouts.recordManualPayment(ctx, ids[0], { outcome: "SUCCEEDED", providerRef: "OM-779", cost: "0" }, admin), { code: "WITHDRAWAL_CLOSED" });
  await assert.rejects(payouts.recordManualPayment(ctx, ids[1], { outcome: "SUCCEEDED", providerRef: "OM-778", cost: "0" }, admin), { code: "REFERENCE_USED" });
});

test("au-delà du seuil, celui qui approuve ne paie pas", async () => {
  const user = await createMember(ctx);
  await ctx.db.userVerification.create({ data: { userId: user.id, type: "IDENTITY", status: "APPROVED", provider: "test", providerRef: randomUUID() } });
  await earn(ctx, user, "500.00");
  const withdrawal = await withdrawals.requestWithdrawal(ctx, user, { methodId: await method(user, number(5)), amount: "250.00", clientKey: randomUUID() }, origin());
  await payouts.reviewWithdrawal(ctx, withdrawal.id, { decision: "APPROVE" }, admin);
  await ctx.queue.idle();
  assert.equal((await ctx.db.withdrawal.findUniqueOrThrow({ where: { id: withdrawal.id } })).status, "APPROVED", "rien ne part seul");
  await assert.rejects(payouts.sendPayout(ctx, withdrawal.id, admin), { code: "SECOND_PERSON" });
  assert.equal(await payouts.sendPayout(ctx, withdrawal.id, second), "SUCCEEDED");
});

test("la base refuse toute écriture directe dans le registre", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "1.00");
  const account = await ctx.db.ledgerAccount.findFirstOrThrow({ where: { userId: user.id, kind: "USER_AVAILABLE" } });
  const entry = await ctx.db.ledgerEntry.findFirstOrThrow({ where: { accountId: account.id } });
  await assert.rejects(ctx.db.ledgerAccount.update({ where: { id: account.id }, data: { balanceMicros: 999_000_000n } }), /LEDGER_DIRECT/);
  await assert.rejects(ctx.db.$executeRaw`UPDATE ledger_accounts SET "balanceMicros" = 1 WHERE id = ${account.id}`, /LEDGER_DIRECT/);
  await assert.rejects(ctx.db.ledgerEntry.update({ where: { id: entry.id }, data: { amountMicros: 1n } }), /IMMUTABLE/);
  await assert.rejects(ctx.db.ledgerEntry.delete({ where: { id: entry.id } }), /IMMUTABLE/);
  await assert.rejects(ctx.db.auditLog.deleteMany({}), /IMMUTABLE/);
  // Une seule jambe : l'opération est déséquilibrée et la validation échoue.
  await assert.rejects(
    ctx.db.ledgerTransaction.create({ data: { reference: "OP-FAUX", idempotencyKey: randomUUID(), type: "ADJUSTMENT", description: "fraude", entries: { create: { accountId: account.id, direction: "CREDIT", amountMicros: 5_000_000n } } } }),
    /LEDGER_UNBALANCED/,
  );
  assert.equal((await funds(user)).available, 650_000n);
});

test("le débit d'un membre ne peut pas créer de découvert injustifié", async () => {
  const user = await createMember(ctx);
  await assert.rejects(
    ledger.transact(ctx, (tx) => ledger.post(tx, { type: "WITHDRAWAL_RESERVE", key: randomUUID(), description: "x", userId: user.id, lines: [ledger.debit(ledger.user.available(user.id), 1n), ledger.credit(ledger.user.locked(user.id), 1n)] })),
    { code: "INSUFFICIENT_FUNDS" },
  );
});

test("un ajustement important exige deux personnes", async () => {
  const user = await createMember(ctx);
  const request = await adjustments.requestAdjustment(ctx, { userId: user.id, amountMicros: parseUsd("20"), reason: "Erreur de traitement confirmée" }, admin);
  await assert.rejects(adjustments.decideAdjustment(ctx, request.id, { approve: true }, admin), { code: "SECOND_PERSON" });
  assert.equal((await funds(user)).available, 0n);
  await adjustments.decideAdjustment(ctx, request.id, { approve: true }, second);
  await assert.rejects(adjustments.decideAdjustment(ctx, request.id, { approve: true }, second), { code: "ADJUSTMENT_CLOSED" });
  assert.equal((await funds(user)).available, 20_000_000n);
  await assert.rejects(adjustments.requestAdjustment(ctx, { userId: admin.id, amountMicros: 1n, reason: "pour moi" }, superActor(admin.id)), { code: "SELF_REVIEW" });
});

test("un versement partenaire transforme la créance en trésorerie", async () => {
  const before = await treasury.treasuryPosition(ctx);
  await treasury.recordSettlement(ctx, { partnerId: partner.id, periodStart: "2026-11-01", periodEnd: "2026-11-30", expected: "100.00", received: "97.50", reference: "VIR-2026-11", receivedAt: "2026-12-05" }, admin);
  const position = await treasury.treasuryPosition(ctx);
  assert.equal(position.cash - before.cash, parseUsd("97.5"));
  assert.equal(before.receivable - position.receivable, parseUsd("100"));
  assert.equal(position.variance - before.variance, parseUsd("2.5"));
  await assert.rejects(treasury.recordSettlement(ctx, { partnerId: partner.id, periodStart: "2026-11-01", periodEnd: "2026-11-30", expected: "1", received: "1", reference: "VIR-2026-11", receivedAt: "2026-12-05" }, admin), { code: "SETTLEMENT_EXISTS" });
});

test("une conversion signalée attend une décision humaine", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  // Terminée quatre secondes après le démarrage, pour dix minutes annoncées.
  await ctx.db.offerClick.update({ where: { id: click.id }, data: { createdAt: new Date(Date.now() - 4_000) } });
  await sendPostback(ctx, { tx: randomUUID(), user: ref, click: click.id, offer: "enquete-1", usd: "1.00" });
  const conversion = await ctx.db.conversion.findFirstOrThrow({ where: { userId: user.id }, include: { reward: true } });
  assert.ok(conversion.flags.includes("TOO_FAST"));
  assert.equal(conversion.reward?.status, "UNDER_REVIEW");
  ctx.clock.advance(60);
  await jobs.runScheduled(ctx, "rewards.release", { force: true });
  assert.equal((await funds(user)).available, 0n, "le temps ne suffit pas à libérer une récompense suspecte");
  await conversions.decideConversion(ctx, conversion.id, "APPROVE", "Parcours vérifié auprès du partenaire", admin.id);
  assert.equal((await funds(user)).available, 650_000n);
});

test("une approbation manuelle ne raccourcit pas le délai du partenaire", async () => {
  const user = await createMember(ctx);
  const { click, ref } = await startSurvey(user);
  await ctx.db.offerClick.update({ where: { id: click.id }, data: { createdAt: new Date(Date.now() - 4_000) } });
  await sendPostback(ctx, { tx: randomUUID(), user: ref, click: click.id, offer: "enquete-1", usd: "1.00" });
  const conversion = await ctx.db.conversion.findFirstOrThrow({ where: { userId: user.id }, include: { reward: true } });
  assert.equal(conversion.reward?.status, "UNDER_REVIEW");
  // Le doute est levé tout de suite, mais le partenaire peut encore annuler
  // pendant sept jours : rien n'est disponible avant (CDC 32).
  await conversions.decideConversion(ctx, conversion.id, "APPROVE", "Parcours vérifié", admin.id);
  const reward = await ctx.db.reward.findFirstOrThrow({ where: { conversionId: conversion.id } });
  assert.equal(reward.status, "PENDING");
  assert.equal((await funds(user)).available, 0n);
  const audits = await ctx.db.auditLog.count({ where: { entity: "conversion", entityId: conversion.id, action: "conversion.approve" } });
  assert.equal(audits, 1);
  // Une décision refusée par un contrôle ne laisse pas de trace d'audit.
  await assert.rejects(conversions.decideConversion(ctx, conversion.id, "REVERSE", "Essai", admin.id), { code: "CONVERSION_CLOSED" });
  assert.equal(await ctx.db.auditLog.count({ where: { entity: "conversion", entityId: conversion.id, action: "conversion.reverse" } }), 0);
  ctx.clock.advance(8);
  await jobs.runScheduled(ctx, "rewards.release", { force: true });
  assert.equal((await funds(user)).available, 650_000n);
});

test("les exports du portefeuille et les reçus se produisent", async () => {
  const user = await createMember(ctx);
  await earn(ctx, user, "1.00");
  const list = await wallet.listTransactions(ctx, user.id, { page: 1, perPage: 10 });
  assert.equal(list.total, 2);
  assert.match(await wallet.exportTransactions(ctx, user.id, {}, "fr"), /Récompense disponible/);
  const { receipts } = await import("@taskora/core");
  const receipt = await receipts.transactionReceipt(ctx, user.id, list.items[0].id, "fr");
  assert.equal(receipt.data.subarray(0, 5).toString(), "%PDF-");
  const other = await createMember(ctx);
  await assert.rejects(wallet.readTransaction(ctx, other.id, list.items[0].id), { code: "NOT_FOUND" });
});

test("un moyen de retrait ne s'ajoute qu'avec une preuve d'identité, y compris pour un compte Google", async () => {
  const code = (error: unknown) => (error as { code?: string }).code;
  const user = await createMember(ctx);
  const input = { channelCode: "MVOLA", holderName: "Soa Rakoto", destination: number(4), isPrimary: true };
  await assert.rejects(withdrawals.addMethod(ctx, user, input, origin()), (error) => code(error) === "PASSWORD_REQUIRED");
  await assert.rejects(withdrawals.addMethod(ctx, user, { ...input, password: "pas-le-bon-mot-de-passe" }, origin()), (error) => code(error) === "WRONG_PASSWORD");

  // Compte ouvert par Google : ni mot de passe ni double authentification.
  const google = await ctx.db.user.update({ where: { id: (await createMember(ctx)).id }, data: { passwordHash: null } });
  const googleInput = { ...input, destination: number(4) };
  await assert.rejects(withdrawals.addMethod(ctx, google, googleInput, origin()), (error) => code(error) === "EMAIL_CODE_REQUIRED");
  await auth.sendReauthCode(ctx, google);
  await ctx.queue.idle();
  const sent = /\b(\d{6})\b/.exec(messages.outbox.findLast((item) => item.to === google.email)?.text ?? "")?.[1];
  assert.ok(sent, "le code part à l'adresse du compte");
  await assert.rejects(withdrawals.addMethod(ctx, google, { ...googleInput, code: "000000" === sent ? "111111" : "000000" }, origin()), (error) => code(error) === "INVALID_CODE");
  const created = await withdrawals.addMethod(ctx, google, { ...googleInput, code: sent }, origin());
  assert.ok(created.id);
  // Un code ne sert qu'une fois.
  await assert.rejects(withdrawals.addMethod(ctx, google, { ...input, destination: number(4), code: sent }, origin()), (error) => code(error) === "INVALID_CODE");
  // Un compte avec mot de passe n'a pas besoin du code e-mail.
  await assert.rejects(auth.sendReauthCode(ctx, user), (error) => code(error) === "REAUTH_CODE_UNNEEDED");
});

test("la sauvegarde lancée à la main passe par les workers, pas par l'API", async () => {
  const admin = superActor((await createStaff(ctx)).id);
  // L'API n'a ni pg_dump ni les clés du bucket : elle confie la tâche à la file.
  assert.deepEqual(await lists.runJobManually(ctx, "database.backup", { force: true }, { ...admin, ...origin() }), { queued: true });
  await ctx.queue.idle();
  // Sans BACKUP_IN_WORKERS, le worker ne fait rien et le dit.
  const row = await ctx.db.scheduledJob.findUniqueOrThrow({ where: { name: "database.backup" } });
  assert.equal(row.lastStatus, "OK");
  assert.deepEqual(row.lastResult, { enabled: false });
  // Les autres tâches restent exécutées sur place, résultat compris.
  assert.notDeepEqual(await lists.runJobManually(ctx, "rewards.release", { force: true }, { ...admin, ...origin() }), { queued: true });
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { auth, messages, totpCode, users, type DomainError } from "@taskora/core";
import type { User } from "@taskora/database";
import { createMember, origin, quiet, testContext, type TestContext } from "../support/context.ts";

let ctx: TestContext;

before(async () => {
  ctx = await testContext();
});
after(async () => {
  await quiet(ctx);
});

const PASSWORD = "un-mot-de-passe-long";

const signup = (email: string, extra: Record<string, unknown> = {}) =>
  auth.register(
    ctx,
    { firstName: "Hery", lastName: "Rabe", email, password: PASSWORD, country: "MG", locale: "fr", birthDate: "1990-02-01", acceptTerms: true, acceptPrivacy: true, ...extra },
    origin(Math.floor(Math.random() * 200)),
  );

const code = (error: unknown) => (error as DomainError).code;
const lastMail = (to: string) => messages.outbox.findLast((item) => item.to === to);
const tokenIn = (text: string | undefined) => /token=([\w-]+)/.exec(text ?? "")?.[1] ?? "";
const fresh = (user: User) => ctx.db.user.findUniqueOrThrow({ where: { id: user.id } });

test("l'inscription répond de la même façon que l'adresse soit libre ou prise", async () => {
  const member = await createMember(ctx);
  const before = messages.outbox.length;
  await signup(member.email);
  await ctx.queue.idle();
  assert.equal(await ctx.db.user.count({ where: { email: member.email } }), 1);
  // Aucune erreur pour l'inconnu ; le titulaire, lui, est prévenu.
  assert.equal(lastMail(member.email)?.template, "ACCOUNT_EXISTS");
  assert.ok(messages.outbox.length > before);
});

test("un compte non confirmé ne peut pas se connecter, et le lien de confirmation ne sert qu'une fois", async () => {
  const email = `attente-${randomUUID().slice(0, 8)}@exemple.mg`;
  await signup(email);
  await ctx.queue.idle();
  await assert.rejects(auth.login(ctx, { email, password: PASSWORD }, origin(3)), (error) => code(error) === "EMAIL_UNVERIFIED");
  const token = tokenIn(lastMail(email)?.text);
  const session = await auth.verifyEmail(ctx, token, origin(3));
  assert.ok(session.token.length > 20);
  await assert.rejects(auth.verifyEmail(ctx, token, origin(3)), (error) => code(error) === "TOKEN_INVALID");
  const user = await ctx.db.user.findUniqueOrThrow({ where: { email }, include: { wallet: true, consents: true, referralCode: true } });
  assert.equal(user.status, "ACTIVE");
  // Portefeuille, consentements et code de parrainage naissent avec le compte (CDC 9.1, 21.3).
  assert.ok(user.wallet);
  assert.equal(user.consents.length, 2);
  assert.ok(user.referralCode);
});

test("le champ piège, l'âge minimal et les adresses jetables écartent l'inscription", async () => {
  const trap = `robot-${randomUUID().slice(0, 8)}@exemple.mg`;
  await signup(trap, { website: "http://spam.example" });
  assert.equal(await ctx.db.user.count({ where: { email: trap } }), 0);
  const thisYear = new Date().getUTCFullYear();
  await assert.rejects(signup(`jeune-${randomUUID().slice(0, 8)}@exemple.mg`, { birthDate: `${thisYear - 15}-01-01` }), (error) => code(error) === "TOO_YOUNG");
  await assert.rejects(signup(`jetable-${randomUUID().slice(0, 8)}@yopmail.com`), (error) => code(error) === "EMAIL_REFUSED");
  await assert.rejects(signup(`ailleurs-${randomUUID().slice(0, 8)}@exemple.mg`, { country: "KP" }), (error) => code(error) === "COUNTRY_REFUSED");
});

test("cinq échecs n'ouvrent pas le compte, quinze imposent une pause, même avec le bon mot de passe", async () => {
  const member = await createMember(ctx);
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await assert.rejects(auth.login(ctx, { email: member.email, password: "mauvais-mot-de-passe" }, origin(40 + (attempt % 2))), (error) => code(error) === "INVALID_CREDENTIALS");
  }
  await assert.rejects(auth.login(ctx, { email: member.email, password: PASSWORD }, origin(42)), (error) => code(error) === "LOGIN_LOCKED");
  const events = await ctx.db.securityEvent.count({ where: { userId: member.id, type: "LOGIN_FAILED" } });
  assert.equal(events, 15);
});

test("une adresse inconnue reçoit la même réponse qu'un mauvais mot de passe", async () => {
  await assert.rejects(auth.login(ctx, { email: `personne-${randomUUID()}@exemple.mg`, password: PASSWORD }, origin(50)), (error) => code(error) === "INVALID_CREDENTIALS");
});

test("double authentification : défi à la connexion, code non réutilisable, codes de secours à usage unique", async () => {
  const member = await createMember(ctx);
  const login = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(60));
  assert.equal(login.kind, "session");
  const session = login.kind === "session" ? login.session : null;
  const active = await auth.readSession(ctx, session?.token);
  assert.ok(active);

  const { secret } = await auth.beginMfa(ctx, member);
  const now = ctx.now().getTime();
  const { recoveryCodes } = await auth.enableMfa(ctx, member, active.id, totpCode(secret, Math.floor(now / 30_000)), origin(60), { password: PASSWORD });
  assert.equal(recoveryCodes.length, 10);

  const challenge = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(61));
  assert.equal(challenge.kind, "mfa");
  if (challenge.kind !== "mfa") return;
  await assert.rejects(auth.completeMfa(ctx, { challenge: challenge.challenge, code: "000000" }, origin(61)), (error) => code(error) === "INVALID_CODE");
  // Le code de la période suivante n'a pas encore servi : il ouvre la session.
  const next = totpCode(secret, Math.floor(now / 30_000) + 1);
  const opened = await auth.completeMfa(ctx, { challenge: challenge.challenge, code: next }, origin(61));
  assert.equal((await auth.readSession(ctx, opened.token))?.mfa, true);

  // Le même code, intercepté, ne rouvre pas de session.
  const second = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(62));
  if (second.kind !== "mfa") return assert.fail("défi attendu");
  await assert.rejects(auth.completeMfa(ctx, { challenge: second.challenge, code: next }, origin(62)), (error) => code(error) === "INVALID_CODE");

  const recovery = recoveryCodes[0] ?? "";
  await auth.completeMfa(ctx, { challenge: second.challenge, code: recovery.toLowerCase() }, origin(62));
  const third = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(63));
  if (third.kind !== "mfa") return assert.fail("défi attendu");
  await assert.rejects(auth.completeMfa(ctx, { challenge: third.challenge, code: recovery }, origin(63)), (error) => code(error) === "INVALID_CODE");
});

test("la réinitialisation ferme toutes les sessions et retient les retraits un moment", async () => {
  const member = await createMember(ctx);
  const login = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(70));
  const token = login.kind === "session" ? login.session.token : "";
  assert.ok(await auth.readSession(ctx, token));

  await auth.forgotPassword(ctx, { email: member.email }, origin(70));
  await ctx.queue.idle();
  const link = tokenIn(lastMail(member.email)?.text);
  await auth.resetPassword(ctx, { token: link, password: "un-autre-mot-de-passe" }, origin(70));
  assert.equal(await auth.readSession(ctx, token), null);
  await assert.rejects(auth.resetPassword(ctx, { token: link, password: "encore-un-autre-mot" }, origin(70)), (error) => code(error) === "TOKEN_INVALID");
  const updated = await fresh(member);
  assert.ok(updated.withdrawalsLockedUntil && updated.withdrawalsLockedUntil > new Date());
  await assert.rejects(auth.login(ctx, { email: member.email, password: PASSWORD }, origin(71)), (error) => code(error) === "INVALID_CREDENTIALS");
  const relogged = await auth.login(ctx, { email: member.email, password: "un-autre-mot-de-passe" }, origin(71));
  assert.equal(relogged.kind, "session");
});

test("changer de mot de passe par code e-mail : code vérifié côté serveur, preuve liée à la session et à usage unique", async () => {
  const member = await createMember(ctx);
  const login = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(80));
  const session = login.kind === "session" ? login.session : null;
  assert.ok(session);
  const sessionId = (await auth.readSession(ctx, session.token))?.id ?? "";
  assert.ok(sessionId);

  // Sans code vérifié, le mot de passe actuel reste exigé.
  await assert.rejects(auth.changePassword(ctx, member, sessionId, { password: "nouveau-mot-de-passe-1" }, origin(80)), (error) => code(error) === "WRONG_PASSWORD");

  await auth.sendPasswordCode(ctx, member);
  await ctx.queue.idle();
  const sent = /\b(\d{6})\b/.exec(lastMail(member.email)?.text ?? "")?.[1];
  assert.ok(sent, "le code part à l'adresse du compte");
  await assert.rejects(auth.verifyPasswordCode(ctx, member, sessionId, sent === "000000" ? "111111" : "000000"), (error) => code(error) === "INVALID_CODE");
  await auth.verifyPasswordCode(ctx, member, sessionId, sent);
  // Un code ne sert qu'une fois.
  await assert.rejects(auth.verifyPasswordCode(ctx, member, sessionId, sent), (error) => code(error) === "INVALID_CODE");
  // La preuve ne vaut que pour la session qui l'a obtenue.
  await assert.rejects(auth.changePassword(ctx, member, randomUUID(), { password: "nouveau-mot-de-passe-1" }, origin(80)), (error) => code(error) === "WRONG_PASSWORD");

  await auth.changePassword(ctx, member, sessionId, { password: "nouveau-mot-de-passe-1" }, origin(80));
  const relogged = await auth.login(ctx, { email: member.email, password: "nouveau-mot-de-passe-1" }, origin(81));
  assert.equal(relogged.kind, "session");
  // Et la preuve est consommée : un second changement redemande une preuve.
  await assert.rejects(auth.changePassword(ctx, await fresh(member), sessionId, { password: "encore-un-autre-mot-2" }, origin(80)), (error) => code(error) === "WRONG_PASSWORD");
});

test("une adresse inconnue ne révèle rien à la demande de réinitialisation", async () => {
  const email = `inconnu-${randomUUID()}@exemple.mg`;
  await auth.forgotPassword(ctx, { email }, origin(80));
  await ctx.queue.idle();
  assert.equal(lastMail(email), undefined);
  assert.equal(await ctx.db.emailLog.count({ where: { recipient: email } }), 0);
});

test("la connexion Google reste fermée tant qu'elle n'est pas configurée", async () => {
  await assert.rejects(auth.googleStart(ctx, "fr"), (error) => code(error) === "GOOGLE_DISABLED");
});

test("un compte suspendu ne garde pas ses sessions, un compte supprimé non plus", async () => {
  const member = await createMember(ctx);
  const login = await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(90));
  const token = login.kind === "session" ? login.session.token : "";
  await ctx.db.user.update({ where: { id: member.id }, data: { status: "BANNED", statusReason: "Test" } });
  assert.equal(await auth.readSession(ctx, token), null);
  await assert.rejects(auth.login(ctx, { email: member.email, password: PASSWORD }, origin(90)), (error) => code(error) === "ACCOUNT_BANNED");
});

test("export des données puis suppression différée, annulée par une reconnexion", async () => {
  const member = await createMember(ctx);
  await users.requestExport(ctx, member.id);
  const exported = await users.processDataRequests(ctx);
  assert.ok(exported.exported >= 1);
  const request = await ctx.db.dataRequest.findFirstOrThrow({ where: { userId: member.id, type: "EXPORT" } });
  assert.equal(request.status, "COMPLETED");
  const file = await users.readFile(ctx, request.fileId ?? "", { id: member.id, permissions: new Set() });
  const content = JSON.parse(file.data.toString("utf8")) as { user: Record<string, unknown> };
  assert.equal(content.user.email, member.email);
  // Les secrets ne quittent jamais la base, même vers leur titulaire.
  assert.equal("passwordHash" in content.user, false);
  assert.equal("mfaSecretEnc" in content.user, false);
  // Un autre membre ne peut pas lire cette archive.
  const other = await createMember(ctx);
  await assert.rejects(users.readFile(ctx, request.fileId ?? "", { id: other.id, permissions: new Set() }));

  // Suppression demandée, puis reconnexion : la demande tombe.
  await users.requestDeletion(ctx, member, { password: PASSWORD }, origin(91));
  await auth.login(ctx, { email: member.email, password: PASSWORD }, origin(91));
  assert.equal((await ctx.db.dataRequest.findFirstOrThrow({ where: { userId: member.id, type: "DELETION" } })).status, "CANCELLED");
  assert.equal(await ctx.db.notification.count({ where: { userId: member.id, type: "DELETION_CANCELLED" } }), 1, "le membre apprend que la suppression est annulée");

  // Nouvelle demande, laissée à son terme : le compte est anonymisé.
  await users.requestDeletion(ctx, member, { password: PASSWORD }, origin(91));
  ctx.clock.advance(31);
  try {
    await users.processDataRequests(ctx);
  } finally {
    ctx.clock.reset();
  }
  const erased = await fresh(member);
  assert.equal(erased.status, "DELETED");
  assert.notEqual(erased.email, member.email);
  assert.equal(erased.passwordHash, null);
  const profile = await ctx.db.userProfile.findUniqueOrThrow({ where: { userId: member.id } });
  assert.equal(profile.lastName, "supprimé");
  // Le registre, lui, reste intact : la loi impose de garder la trace des paiements.
  assert.ok(await ctx.db.ledgerAccount.count({ where: { userId: member.id } }));
});

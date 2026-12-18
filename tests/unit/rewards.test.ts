import assert from "node:assert/strict";
import { test } from "node:test";
import { rules } from "@taskora/core";
import type { RewardRule } from "@taskora/database";

const rule = { id: null, label: "Générale", userBps: 6500, reserveBps: 1000, fixedUserMicros: null, minUserMicros: null, maxUserMicros: null };

test("répartit un dollar comme l'exemple du cahier des charges", () => {
  assert.deepEqual(rules.splitReward(1_000_000n, rule), { gross: 1_000_000n, user: 650_000n, reserve: 100_000n, commission: 250_000n });
});

test("les trois parts font toujours le total", () => {
  for (let index = 0; index < 5_000; index += 1) {
    const gross = BigInt(Math.floor(Math.random() * 50_000_000));
    const userBps = Math.floor(Math.random() * 10_001);
    const split = rules.splitReward(gross, { ...rule, userBps, reserveBps: Math.floor(Math.random() * (10_001 - userBps)), minUserMicros: index % 3 === 0 ? 500_000n : null, maxUserMicros: index % 5 === 0 ? 900_000n : null });
    assert.equal(split.user + split.reserve + split.commission, gross);
    assert.ok(split.user >= 0n && split.reserve >= 0n && split.commission >= 0n);
  }
});

test("une récompense fixe ne dépasse jamais le revenu du partenaire", () => {
  assert.equal(rules.splitReward(300_000n, { ...rule, fixedUserMicros: 500_000n }).user, 300_000n);
  assert.equal(rules.splitReward(2_000_000n, { ...rule, fixedUserMicros: 500_000n }).user, 500_000n);
  assert.equal(rules.splitReward(0n, rule).user, 0n);
  assert.throws(() => rules.splitReward(-1n, rule));
});

const make = (data: Partial<RewardRule>): RewardRule => ({ ...rule, id: "r", partnerId: null, categoryCode: null, offerId: null, active: true, startsAt: null, endsAt: null, createdBy: null, createdAt: new Date(0), updatedAt: new Date(0), ...data }) as RewardRule;
const target = { partnerId: "p1", categoryCode: "SURVEY", offerId: "o1" };
const now = new Date("2026-12-01T00:00:00Z");

test("la règle la plus précise l'emporte", () => {
  const list = [make({ id: "categorie", categoryCode: "SURVEY" }), make({ id: "partenaire", partnerId: "p1" }), make({ id: "offre", offerId: "o1" }), make({ id: "autre", partnerId: "p2" })];
  assert.equal(rules.pickRule(list, target, now)?.id, "offre");
  assert.equal(rules.pickRule(list, { ...target, offerId: "o2" }, now)?.id, "partenaire");
  assert.equal(rules.pickRule(list, { partnerId: "p9", categoryCode: "SURVEY", offerId: null }, now)?.id, "categorie");
  assert.equal(rules.pickRule(list, { partnerId: "p9", categoryCode: "VISIT", offerId: null }, now), null);
});

test("une règle hors de sa période ou inactive est ignorée", () => {
  const list = [make({ id: "passee", endsAt: new Date("2026-11-01") }), make({ id: "future", startsAt: new Date("2027-01-01") }), make({ id: "coupee", active: false })];
  assert.equal(rules.pickRule(list, target, now), null);
});

test("une annulation partielle reste proportionnelle et bornée", () => {
  assert.equal(rules.proportional(650_000n, 500_000n, 1_000_000n), 325_000n);
  assert.equal(rules.proportional(650_000n, 2_000_000n, 1_000_000n), 650_000n);
});

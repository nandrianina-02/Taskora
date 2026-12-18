import assert from "node:assert/strict";
import { test } from "node:test";
import { applyBps, convertFromUsd, formatUsd, maskDestination, microsToDecimal, normalizeDestination, parsePartnerUsd, parseUsd, rateWithMargin } from "@taskora/shared";

test("lit un montant sans passer par un nombre flottant", () => {
  assert.equal(parseUsd("0.1") + parseUsd("0.2"), parseUsd("0.3"));
  assert.equal(parseUsd("1.25"), 1_250_000n);
  assert.equal(parseUsd("-3.000001"), -3_000_001n);
  assert.throws(() => parseUsd("1.2345678"), /trop précis/);
  assert.throws(() => parseUsd("1,5"), /illisible/);
  assert.throws(() => parseUsd("1e3"), /illisible/);
});

test("tronque le montant d'un partenaire, sans jamais l'augmenter", () => {
  assert.equal(parsePartnerUsd("0.12345678"), 123_456n);
  assert.equal(parsePartnerUsd(0.0000001), 0n);
  assert.equal(parsePartnerUsd(0.07), 70_000n);
});

test("écrit un montant exact", () => {
  assert.equal(microsToDecimal(1_250_000n), "1.25");
  assert.equal(microsToDecimal(-500n), "-0.0005");
  assert.equal(microsToDecimal(3_000_000n), "3.00");
  assert.match(formatUsd(1_500_000n, "fr"), /^1,50\s?USD$/);
  assert.equal(formatUsd(1_500_000n, "en"), "$1.50");
});

test("arrondit une part vers le bas", () => {
  assert.equal(applyBps(1n, 6500), 0n);
  assert.equal(applyBps(1_000_000n, 6500), 650_000n);
  assert.equal(applyBps(3n, 3333), 0n);
});

test("convertit vers la devise locale sans dépasser le montant débité", () => {
  assert.equal(convertFromUsd(10_000_000n, "4500.5", "MGA"), "45005");
  assert.equal(convertFromUsd(1_999_999n, "4500.5", "MGA"), "9000");
  assert.equal(convertFromUsd(1_000_000n, "0.9199", "EUR"), "0.91");
  assert.equal(convertFromUsd(1_000_000n, "0.0000153", "BTC"), "0.00001530");
  assert.equal(rateWithMargin("4500", 100), "4455");
  assert.throws(() => convertFromUsd(-1n, "1", "EUR"), /négatif/);
});

test("contrôle l'opérateur d'un numéro malgache", () => {
  assert.equal(normalizeDestination("PHONE_MVOLA", "034 12 345 67"), "+261341234567");
  assert.equal(normalizeDestination("PHONE_MVOLA", "+261 38 12 345 67"), "+261381234567");
  assert.equal(normalizeDestination("PHONE_MVOLA", "032 12 345 67"), null, "un numéro Orange n'est pas un compte MVola");
  assert.equal(normalizeDestination("PHONE_ORANGE", "0321234567"), "+261321234567");
  assert.equal(normalizeDestination("PHONE_AIRTEL", "0331234567"), "+261331234567");
  assert.equal(normalizeDestination("PHONE_AIRTEL", "033123456"), null);
  assert.equal(normalizeDestination("EMAIL_PAYPAL", "Nom@Exemple.FR"), "nom@exemple.fr");
  assert.equal(normalizeDestination("EVM", "0x123"), null);
  assert.equal(normalizeDestination("INCONNU", "x"), null);
});

test("masque une destination", () => {
  const masked = maskDestination("PHONE_MVOLA", "+261341234567");
  assert.ok(masked.startsWith("034") && masked.endsWith("67") && !masked.includes("1234"));
  assert.equal(maskDestination("EMAIL_PAYPAL", "soanirina@exemple.fr").includes("soanirina"), false);
});

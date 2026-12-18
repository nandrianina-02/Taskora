import type { Context } from "./context.js";

/**
 * Re-chiffre toutes les colonnes sensibles avec la clé courante (CDC 21.2).
 * À lancer après avoir placé la nouvelle clé en tête de ENCRYPTION_KEYS, en
 * gardant l'ancienne derrière elle ; une fois terminé, l'ancienne peut partir.
 * Chaque ligne est réécrite seule : une interruption se reprend sans dommage.
 */
export async function reencryptAll(ctx: Context): Promise<Record<string, number>> {
  const cipher = ctx.cipher;
  const rotate = (value: string | null) => (value && cipher.needsRotation(value) ? cipher.encrypt(cipher.decrypt(value)) : null);
  const counts = { partnerCredentials: 0, mfaSecrets: 0, withdrawalMethods: 0, withdrawals: 0 };

  for (const row of await ctx.db.partnerCredential.findMany({ select: { partnerId: true, key: true, valueEnc: true } })) {
    const next = rotate(row.valueEnc);
    if (!next) continue;
    await ctx.db.partnerCredential.update({ where: { partnerId_key: { partnerId: row.partnerId, key: row.key } }, data: { valueEnc: next } });
    counts.partnerCredentials += 1;
  }
  for (const row of await ctx.db.user.findMany({ where: { mfaSecretEnc: { not: null } }, select: { id: true, mfaSecretEnc: true } })) {
    const next = rotate(row.mfaSecretEnc);
    if (!next) continue;
    await ctx.db.user.update({ where: { id: row.id }, data: { mfaSecretEnc: next } });
    counts.mfaSecrets += 1;
  }
  // Les destinations effacées (compte supprimé) sont vides : rien à déchiffrer.
  for (const row of await ctx.db.withdrawalMethod.findMany({ where: { destinationEnc: { not: "" } }, select: { id: true, destinationEnc: true } })) {
    const next = rotate(row.destinationEnc);
    if (!next) continue;
    await ctx.db.withdrawalMethod.update({ where: { id: row.id }, data: { destinationEnc: next } });
    counts.withdrawalMethods += 1;
  }
  for (const row of await ctx.db.withdrawal.findMany({ where: { destinationEnc: { not: "" } }, select: { id: true, destinationEnc: true } })) {
    const next = rotate(row.destinationEnc);
    if (!next) continue;
    // La destination ne change pas : seule sa forme chiffrée est réécrite.
    await ctx.db.withdrawal.update({ where: { id: row.id }, data: { destinationEnc: next } });
    counts.withdrawals += 1;
  }
  return counts;
}

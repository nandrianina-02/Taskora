import type { Partner } from "@taskora/database";
import type { AdapterContext, PartnerAdapter } from "@taskora/partner-engine";
import type { Context } from "../platform/context.js";
import { randomToken } from "../platform/crypto.js";

/** Adresse publique des notifications. Elle entre dans le calcul de certaines signatures. */
export const webhookUrl = (ctx: Context, slug: string): string => `${ctx.config.API_URL.replace(/\/$/, "")}/api/v1/webhooks/${slug}`;

export async function adapterContext(ctx: Context, partner: Partner): Promise<{ adapter: PartnerAdapter; context: AdapterContext }> {
  const rows = await ctx.db.partnerCredential.findMany({ where: { partnerId: partner.id } });
  return {
    adapter: ctx.partners.get(partner.adapter),
    context: {
      credentials: Object.fromEntries(rows.map((row) => [row.key, ctx.cipher.decrypt(row.valueEnc)])),
      settings: partner.settings as AdapterContext["settings"],
      http: ctx.http,
      webhookUrl: webhookUrl(ctx, partner.slug),
    },
  };
}

/** Pseudonyme d'un utilisateur chez un partenaire, différent d'un partenaire à l'autre. */
export async function partnerUserRef(ctx: Context, partnerId: string, userId: string): Promise<string> {
  const existing = await ctx.db.partnerUser.findUnique({ where: { partnerId_userId: { partnerId, userId } } });
  if (existing) return existing.ref;
  await ctx.db.partnerUser.createMany({ data: [{ ref: randomToken(18).replace(/[-_]/g, "x"), partnerId, userId }], skipDuplicates: true });
  return (await ctx.db.partnerUser.findUniqueOrThrow({ where: { partnerId_userId: { partnerId, userId } } })).ref;
}

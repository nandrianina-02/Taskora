import type { AnyDatabase, Campaign, RewardRule } from "@taskora/database";
import { applyBps, maxBig, minBig } from "@taskora/shared";
import type { Settings } from "../platform/settings.js";

export interface AppliedRule {
  id: string | null;
  label: string;
  userBps: number;
  reserveBps: number;
  fixedUserMicros: bigint | null;
  minUserMicros: bigint | null;
  maxUserMicros: bigint | null;
}

export interface RewardSplit {
  gross: bigint;
  user: bigint;
  commission: bigint;
  reserve: bigint;
}

/**
 * Répartit un revenu partenaire (CDC 8.1). La commission est le reste de la
 * division, jamais un pourcentage calculé à part : la somme des trois parts
 * égale donc toujours le revenu, au micro-dollar près.
 */
export function splitReward(gross: bigint, rule: AppliedRule): RewardSplit {
  if (gross < 0n) throw new RangeError("Un revenu ne peut pas être négatif");
  let user = rule.fixedUserMicros !== null ? rule.fixedUserMicros : applyBps(gross, rule.userBps);
  if (rule.minUserMicros !== null) user = maxBig(user, rule.minUserMicros);
  if (rule.maxUserMicros !== null) user = minBig(user, rule.maxUserMicros);
  user = minBig(maxBig(user, 0n), gross);
  const reserve = minBig(applyBps(gross, rule.reserveBps), gross - user);
  return { gross, user, reserve, commission: gross - user - reserve };
}

/** Part d'un montant annulé, sans jamais dépasser ce qui reste à reprendre. */
export function proportional(part: bigint, removedGross: bigint, gross: bigint): bigint {
  if (gross === 0n || removedGross >= gross) return part;
  return (part * removedGross) / gross;
}

export interface RuleTarget {
  partnerId: string;
  categoryCode: string | null;
  offerId: string | null;
}

const within = (start: Date | null, end: Date | null, now: Date) => (!start || start <= now) && (!end || end > now);

/** La règle la plus précise l'emporte ; à précision égale, la plus récente. */
export function pickRule(rules: RewardRule[], target: RuleTarget, now: Date): RewardRule | null {
  let best: { rule: RewardRule; score: number } | null = null;
  for (const rule of rules) {
    if (!rule.active || !within(rule.startsAt, rule.endsAt, now)) continue;
    if (rule.offerId && rule.offerId !== target.offerId) continue;
    if (rule.partnerId && rule.partnerId !== target.partnerId) continue;
    if (rule.categoryCode && rule.categoryCode !== target.categoryCode) continue;
    const score = (rule.offerId ? 8 : 0) + (rule.partnerId ? 4 : 0) + (rule.categoryCode ? 2 : 0);
    if (!best || score > best.score || (score === best.score && rule.createdAt > best.rule.createdAt)) best = { rule, score };
  }
  return best?.rule ?? null;
}

export interface RuleBook {
  for(target: RuleTarget): AppliedRule;
}

export async function loadRuleBook(db: AnyDatabase, settings: Settings, now: Date): Promise<RuleBook> {
  const [rules, userBps, reserveBps] = await Promise.all([
    db.rewardRule.findMany({ where: { active: true } }),
    settings.get("rewards.userBps"),
    settings.get("rewards.reserveBps"),
  ]);
  const fallback: AppliedRule = { id: null, label: "Répartition générale", userBps, reserveBps, fixedUserMicros: null, minUserMicros: null, maxUserMicros: null };
  return {
    for(target) {
      const rule = pickRule(rules, target, now);
      if (!rule) return fallback;
      const { id, label, fixedUserMicros, minUserMicros, maxUserMicros } = rule;
      return { id, label, userBps: rule.userBps, reserveBps: rule.reserveBps, fixedUserMicros, minUserMicros, maxUserMicros };
    },
  };
}

export function campaignApplies(campaign: Campaign, target: RuleTarget & { country: string }, now: Date): boolean {
  return (
    campaign.active &&
    campaign.startsAt <= now &&
    campaign.endsAt > now &&
    campaign.spentMicros < campaign.budgetMicros &&
    (campaign.categories.length === 0 || (target.categoryCode !== null && campaign.categories.includes(target.categoryCode))) &&
    (campaign.partnerIds.length === 0 || campaign.partnerIds.includes(target.partnerId)) &&
    (campaign.countries.length === 0 || campaign.countries.includes(target.country))
  );
}

export const campaignBonus = (campaign: Campaign, userMicros: bigint): bigint =>
  userMicros > 0n ? applyBps(userMicros, campaign.bonusBps) + campaign.bonusMicros : 0n;

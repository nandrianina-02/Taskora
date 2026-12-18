import type { AnyDatabase, DatabaseTx, Direction, LedgerAccountKind, LedgerTransactionType } from "@taskora/database";
import type { Context } from "../platform/context.js";
import { toJson } from "../platform/context.js";
import { reference } from "../platform/crypto.js";
import { fromDatabase } from "../platform/errors.js";

/**
 * Registre à double entrée (CDC 9.3).
 *
 * Aucune fonction de ce fichier n'écrit un solde : elle insère des écritures,
 * et la base en déduit les soldes. L'équilibre, l'interdiction des soldes
 * négatifs et l'immuabilité sont garantis par les déclencheurs SQL, même si
 * cette couche contenait une erreur.
 */
const NORMAL_SIDE: Record<LedgerAccountKind, Direction> = {
  USER_PENDING: "CREDIT",
  USER_AVAILABLE: "CREDIT",
  USER_LOCKED: "CREDIT",
  PARTNER_UNCONFIRMED: "DEBIT",
  PARTNER_RECEIVABLE: "DEBIT",
  CASH: "DEBIT",
  COMMISSION_UNCONFIRMED: "CREDIT",
  COMMISSION: "CREDIT",
  RESERVE_UNCONFIRMED: "CREDIT",
  RESERVE: "CREDIT",
  WITHDRAWAL_FEES: "CREDIT",
  PAYOUT_COSTS: "DEBIT",
  PROMOTION_EXPENSE: "DEBIT",
  TASK_EXPENSE: "DEBIT",
  ADJUSTMENTS: "DEBIT",
  SETTLEMENT_VARIANCE: "DEBIT",
  CAPITAL: "CREDIT",
};

export interface AccountRef {
  kind: LedgerAccountKind;
  userId?: string;
  partnerId?: string;
}

const KIND_SLUG: Partial<Record<LedgerAccountKind, string>> = {
  USER_PENDING: "pending",
  USER_AVAILABLE: "available",
  USER_LOCKED: "locked",
  PARTNER_UNCONFIRMED: "unconfirmed",
  PARTNER_RECEIVABLE: "receivable",
};

export function accountCode(ref: AccountRef): string {
  if (ref.kind.startsWith("USER_")) {
    if (!ref.userId) throw new Error(`${ref.kind} exige un utilisateur`);
    return `user:${ref.userId}:${KIND_SLUG[ref.kind]}`;
  }
  if (ref.kind.startsWith("PARTNER_")) {
    if (!ref.partnerId) throw new Error(`${ref.kind} exige un partenaire`);
    return `partner:${ref.partnerId}:${KIND_SLUG[ref.kind]}`;
  }
  return `system:${ref.kind.toLowerCase()}`;
}

export const user = {
  pending: (userId: string): AccountRef => ({ kind: "USER_PENDING", userId }),
  available: (userId: string): AccountRef => ({ kind: "USER_AVAILABLE", userId }),
  locked: (userId: string): AccountRef => ({ kind: "USER_LOCKED", userId }),
};
export const system = (kind: LedgerAccountKind): AccountRef => ({ kind });

export interface Line {
  account: AccountRef;
  direction: Direction;
  amount: bigint;
}
export const debit = (account: AccountRef, amount: bigint): Line => ({ account, direction: "DEBIT", amount });
export const credit = (account: AccountRef, amount: bigint): Line => ({ account, direction: "CREDIT", amount });

export interface PostInput {
  type: LedgerTransactionType;
  /** Nature et objet de l'opération : la rejouer ne produit aucune écriture. */
  key: string;
  description: string;
  lines: Line[];
  userId?: string;
  rewardId?: string;
  withdrawalId?: string;
  reversesId?: string;
  actorId?: string | null;
  metadata?: unknown;
}

async function accountId(tx: AnyDatabase, ref: AccountRef): Promise<string> {
  const code = accountCode(ref);
  const found = await tx.ledgerAccount.findUnique({ where: { code }, select: { id: true } });
  if (found) return found.id;
  const wallet = ref.userId ? await tx.wallet.findUnique({ where: { userId: ref.userId }, select: { id: true } }) : null;
  // skipDuplicates : deux transactions peuvent ouvrir le même compte à la fois.
  await tx.ledgerAccount.createMany({
    data: [{ code, kind: ref.kind, normalSide: NORMAL_SIDE[ref.kind], userId: ref.userId, partnerId: ref.partnerId, walletId: wallet?.id }],
    skipDuplicates: true,
  });
  return (await tx.ledgerAccount.findUniqueOrThrow({ where: { code }, select: { id: true } })).id;
}

export async function post(tx: DatabaseTx, input: PostInput): Promise<{ id: string; reference: string; created: boolean }> {
  const existing = await tx.ledgerTransaction.findUnique({ where: { idempotencyKey: input.key }, select: { id: true, reference: true } });
  if (existing) return { ...existing, created: false };

  const lines = input.lines.filter((line) => line.amount !== 0n);
  const total = lines.reduce((sum, line) => sum + (line.direction === "DEBIT" ? line.amount : -line.amount), 0n);
  if (lines.length < 2 || total !== 0n) throw new Error(`Opération ${input.key} déséquilibrée de ${total}`);

  const transaction = await tx.ledgerTransaction.create({
    data: {
      reference: reference("OP"),
      idempotencyKey: input.key,
      type: input.type,
      description: input.description,
      userId: input.userId,
      rewardId: input.rewardId,
      withdrawalId: input.withdrawalId,
      reversesId: input.reversesId,
      actorId: input.actorId ?? null,
      metadata: input.metadata === undefined ? undefined : toJson(input.metadata),
    },
    select: { id: true, reference: true },
  });
  // Chaque écriture verrouille son compte. Un ordre commun à toutes les
  // opérations évite que deux d'entre elles s'attendent mutuellement.
  const ordered = [...lines].sort((a, b) => accountCode(a.account).localeCompare(accountCode(b.account)));
  for (const line of ordered) {
    await tx.ledgerEntry.create({
      data: { transactionId: transaction.id, accountId: await accountId(tx, line.account), direction: line.direction, amountMicros: line.amount },
      select: { id: true },
    });
  }
  return { ...transaction, created: true };
}

/** Transaction reprise automatiquement en cas d'interblocage ou de conflit. */
export async function transact<T>(ctx: Context, run: (tx: DatabaseTx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await ctx.db.$transaction(run);
    } catch (error) {
      const text = error instanceof Error ? `${(error as { code?: string }).code ?? ""} ${error.message}` : "";
      if (attempt < 4 && /P2034|40P01|40001|deadlock/i.test(text)) {
        await new Promise((resolve) => setTimeout(resolve, 20 * 2 ** attempt + Math.random() * 30));
        continue;
      }
      throw fromDatabase(error) ?? error;
    }
  }
}

export async function openWallet(tx: DatabaseTx, userId: string): Promise<void> {
  await tx.wallet.upsert({ where: { userId }, create: { userId }, update: {} });
  for (const ref of [user.available(userId), user.pending(userId), user.locked(userId)]) await accountId(tx, ref);
}

export interface Balances {
  available: bigint;
  pending: bigint;
  locked: bigint;
}

export async function balances(db: AnyDatabase, userId: string): Promise<Balances> {
  const accounts = await db.ledgerAccount.findMany({ where: { userId }, select: { kind: true, balanceMicros: true } });
  const of = (kind: LedgerAccountKind) => accounts.find((account) => account.kind === kind)?.balanceMicros ?? 0n;
  return { available: of("USER_AVAILABLE"), pending: of("USER_PENDING"), locked: of("USER_LOCKED") };
}

export async function systemBalances(db: AnyDatabase): Promise<Record<LedgerAccountKind, bigint>> {
  const rows = await db.ledgerAccount.groupBy({ by: ["kind"], _sum: { balanceMicros: true } });
  const result = Object.fromEntries(Object.keys(NORMAL_SIDE).map((kind) => [kind, 0n])) as Record<LedgerAccountKind, bigint>;
  for (const row of rows) result[row.kind] = row._sum.balanceMicros ?? 0n;
  return result;
}

export interface IntegrityIssue {
  code: string;
  detail: string;
  subject?: string;
}

/**
 * Contrôle complet du registre, exécuté chaque nuit. Les déclencheurs rendent
 * ces anomalies impossibles en fonctionnement normal ; les chercher quand même
 * protège d'une restauration partielle ou d'une intervention directe en base.
 */
export async function checkIntegrity(db: AnyDatabase): Promise<IntegrityIssue[]> {
  const issues: IntegrityIssue[] = [];
  const unbalanced = await db.$queryRaw<Array<{ id: string; gap: string }>>`
    SELECT "transactionId" AS id, SUM(CASE direction WHEN 'DEBIT' THEN "amountMicros" ELSE -"amountMicros" END)::text AS gap
    FROM ledger_entries GROUP BY "transactionId"
    HAVING SUM(CASE direction WHEN 'DEBIT' THEN "amountMicros" ELSE -"amountMicros" END) <> 0 LIMIT 50`;
  for (const row of unbalanced) issues.push({ code: "UNBALANCED", subject: row.id, detail: `Écart de ${row.gap} micro-dollars` });

  const drift = await db.$queryRaw<Array<{ code: string; stored: string; computed: string }>>`
    SELECT a.code, a."balanceMicros"::text AS stored,
           COALESCE(SUM(CASE WHEN e.direction = a."normalSide" THEN e."amountMicros" ELSE -e."amountMicros" END), 0)::text AS computed
    FROM ledger_accounts a LEFT JOIN ledger_entries e ON e."accountId" = a.id
    GROUP BY a.id
    HAVING a."balanceMicros" <> COALESCE(SUM(CASE WHEN e.direction = a."normalSide" THEN e."amountMicros" ELSE -e."amountMicros" END), 0)
    LIMIT 50`;
  for (const row of drift) issues.push({ code: "BALANCE_DRIFT", subject: row.code, detail: `Solde ${row.stored}, écritures ${row.computed}` });

  const locked = await db.$queryRaw<Array<{ code: string; locked: string; expected: string }>>`
    SELECT a.code, a."balanceMicros"::text AS locked, COALESCE(w.total, 0)::text AS expected
    FROM ledger_accounts a
    LEFT JOIN (SELECT "userId", SUM("amountMicros") AS total FROM withdrawals
               WHERE status IN ('REQUESTED', 'IN_REVIEW', 'APPROVED', 'PROCESSING') GROUP BY "userId") w ON w."userId" = a."userId"
    WHERE a.kind = 'USER_LOCKED' AND a."balanceMicros" <> COALESCE(w.total, 0) LIMIT 50`;
  for (const row of locked) issues.push({ code: "LOCKED_MISMATCH", subject: row.code, detail: `Bloqué ${row.locked}, retraits ouverts ${row.expected}` });

  const pending = await db.$queryRaw<Array<{ code: string; pending: string; expected: string }>>`
    SELECT a.code, a."balanceMicros"::text AS pending, COALESCE(r.total, 0)::text AS expected
    FROM ledger_accounts a
    LEFT JOIN (
      SELECT w."userId", SUM(w."userMicros" + w."bonusMicros" - COALESCE(v.done, 0)) AS total
      FROM rewards w
      LEFT JOIN (SELECT "rewardId", SUM("amountMicros" + "bonusMicros") AS done FROM reward_reversals GROUP BY "rewardId") v ON v."rewardId" = w.id
      WHERE w.status IN ('PENDING', 'UNDER_REVIEW') GROUP BY w."userId"
    ) r ON r."userId" = a."userId"
    WHERE a.kind = 'USER_PENDING' AND a."balanceMicros" <> COALESCE(r.total, 0) LIMIT 50`;
  for (const row of pending) issues.push({ code: "PENDING_MISMATCH", subject: row.code, detail: `En attente ${row.pending}, récompenses ${row.expected}` });

  const twice = await db.$queryRaw<Array<{ id: string; n: number }>>`
    SELECT "withdrawalId" AS id, COUNT(*)::int AS n FROM payment_transactions WHERE status = 'SUCCEEDED' GROUP BY "withdrawalId" HAVING COUNT(*) > 1`;
  for (const row of twice) issues.push({ code: "PAID_TWICE", subject: row.id, detail: `${row.n} paiements réussis` });
  return issues;
}

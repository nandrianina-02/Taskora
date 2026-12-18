-- Garde-fous que Prisma ne sait pas exprimer (CDC 9.3, 26, 32).
--
-- Ces règles vivent dans la base, et non dans le code, pour une raison précise :
-- une erreur de programmation, un script ponctuel ou une console ouverte en
-- production ne doivent pas pouvoir les contourner.

-- 1. Le solde d'un compte ne change que par l'insertion d'une écriture.
CREATE OR REPLACE FUNCTION ledger_entry_before_insert() RETURNS trigger AS $$
DECLARE
  account    ledger_accounts%ROWTYPE;
  tx_type    "LedgerTransactionType";
  delta      BIGINT;
  new_balance BIGINT;
BEGIN
  IF NEW."amountMicros" <= 0 THEN
    RAISE EXCEPTION 'LEDGER_AMOUNT: une écriture porte un montant strictement positif';
  END IF;

  -- Le verrou de ligne sérialise les écritures concurrentes sur un même compte.
  SELECT * INTO account FROM ledger_accounts WHERE id = NEW."accountId" FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LEDGER_ACCOUNT: compte introuvable';
  END IF;

  delta := CASE WHEN NEW.direction = account."normalSide" THEN NEW."amountMicros" ELSE -NEW."amountMicros" END;
  new_balance := account."balanceMicros" + delta;

  IF new_balance < 0 AND delta < 0 AND account.kind IN ('USER_PENDING', 'USER_AVAILABLE', 'USER_LOCKED') THEN
    SELECT type INTO tx_type FROM ledger_transactions WHERE id = NEW."transactionId";
    -- Seules une annulation du partenaire ou une correction approuvée peuvent
    -- rendre un solde disponible négatif : c'est alors une dette justifiée.
    IF account.kind <> 'USER_AVAILABLE' OR tx_type NOT IN ('REWARD_REVERSAL', 'ADJUSTMENT') THEN
      RAISE EXCEPTION 'LEDGER_NEGATIVE: solde insuffisant sur %', account.code;
    END IF;
  END IF;

  NEW."balanceAfterMicros" := new_balance;
  UPDATE ledger_accounts SET "balanceMicros" = new_balance WHERE id = account.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entry_before_insert
  BEFORE INSERT ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_entry_before_insert();

CREATE OR REPLACE FUNCTION ledger_account_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."balanceMicros" <> 0 THEN
      RAISE EXCEPTION 'LEDGER_DIRECT: un compte s''ouvre à zéro';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: un compte du registre ne se supprime pas';
  END IF;
  IF NEW."balanceMicros" IS DISTINCT FROM OLD."balanceMicros" AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'LEDGER_DIRECT: un solde ne se modifie que par une écriture';
  END IF;
  IF NEW.kind <> OLD.kind OR NEW."normalSide" <> OLD."normalSide" OR NEW.code <> OLD.code THEN
    RAISE EXCEPTION 'LEDGER_IMMUTABLE: la nature d''un compte est fixe';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_account_guard
  BEFORE INSERT OR UPDATE OR DELETE ON ledger_accounts
  FOR EACH ROW EXECUTE FUNCTION ledger_account_guard();

-- 2. Une opération est équilibrée, vérifiée à la validation de la transaction.
CREATE OR REPLACE FUNCTION ledger_check_balanced(tx_id TEXT) RETURNS void AS $$
DECLARE
  debits  NUMERIC;
  credits NUMERIC;
  lines   INT;
BEGIN
  SELECT COALESCE(SUM("amountMicros") FILTER (WHERE direction = 'DEBIT'), 0),
         COALESCE(SUM("amountMicros") FILTER (WHERE direction = 'CREDIT'), 0),
         COUNT(*)
    INTO debits, credits, lines
    FROM ledger_entries WHERE "transactionId" = tx_id;
  IF lines < 2 OR debits <> credits THEN
    RAISE EXCEPTION 'LEDGER_UNBALANCED: opération % (débit %, crédit %, % lignes)', tx_id, debits, credits, lines;
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION ledger_entry_balanced() RETURNS trigger AS $$
BEGIN
  PERFORM ledger_check_balanced(NEW."transactionId");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION ledger_transaction_balanced() RETURNS trigger AS $$
BEGIN
  PERFORM ledger_check_balanced(NEW.id);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_entry_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_entry_balanced();

CREATE CONSTRAINT TRIGGER ledger_transaction_balanced
  AFTER INSERT ON ledger_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_transaction_balanced();

-- 3. Le passé ne se réécrit pas : une correction est une nouvelle écriture.
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE: % est en ajout seul', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER ledger_transactions_immutable BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER setting_history_immutable BEFORE UPDATE OR DELETE ON setting_history
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- 4. Jamais deux paiements actifs ou réussis pour un même retrait.
CREATE UNIQUE INDEX payment_transactions_one_active
  ON payment_transactions ("withdrawalId")
  WHERE status IN ('CREATED', 'SENT', 'UNKNOWN', 'SUCCEEDED');

-- 5. Cohérence des montants.
ALTER TABLE withdrawals
  ADD CONSTRAINT withdrawals_amounts CHECK (
    "amountMicros" > 0 AND "feeMicros" >= 0 AND "netMicros" > 0 AND "netMicros" = "amountMicros" - "feeMicros"
  );
ALTER TABLE rewards
  ADD CONSTRAINT rewards_split CHECK (
    "userMicros" >= 0 AND "commissionMicros" >= 0 AND "reserveMicros" >= 0 AND "bonusMicros" >= 0
    AND "userMicros" + "commissionMicros" + "reserveMicros" = "grossMicros"
  );
ALTER TABLE reward_rules
  ADD CONSTRAINT reward_rules_shares CHECK (
    "userBps" BETWEEN 0 AND 10000 AND "reserveBps" BETWEEN 0 AND 10000 AND "userBps" + "reserveBps" <= 10000
  );
ALTER TABLE campaigns
  ADD CONSTRAINT campaigns_budget CHECK ("spentMicros" <= "budgetMicros");
ALTER TABLE manual_tasks
  ADD CONSTRAINT manual_tasks_places CHECK ("placesTaken" >= 0 AND "placesTaken" <= "maxPlaces");
ALTER TABLE referrals
  ADD CONSTRAINT referrals_not_self CHECK ("referrerId" <> "refereeId");

-- 6. Unicités conditionnelles.
CREATE UNIQUE INDEX withdrawal_methods_one_primary
  ON withdrawal_methods ("userId") WHERE "isPrimary" AND "archivedAt" IS NULL;
CREATE UNIQUE INDEX content_pages_one_current
  ON content_pages (slug, locale) WHERE current;

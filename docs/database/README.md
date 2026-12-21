# Base de données

PostgreSQL, décrite par Prisma dans `packages/database/prisma/schema.prisma`.
Les règles que Prisma ne sait pas exprimer vivent dans la migration
`20261217000001_garde_fous`, pour qu'aucun script ponctuel ni console ouverte en
production ne puisse les contourner (CDC 9.3, 26, 32).

Sauvegardes et restauration : [backups.md](backups.md).

## Familles de tables

| Famille | Modèles principaux |
|---|---|
| Comptes et sécurité | `User`, `UserProfile`, `UserSession`, `UserDevice`, `UserVerification`, `AuthToken`, `Role`, `Permission`, `RolePermission`, `UserRole`, `UserConsent`, `UserNote`, `DataRequest` |
| Partenaires et missions | `Country`, `Partner`, `PartnerCredential`, `PartnerCountry`, `PartnerCategory`, `PartnerUser` (pseudonyme du membre chez le partenaire), `PartnerSyncLog`, `PartnerSettlement`, `OfferCategory`, `Offer`, `UserOffer`, `OfferClick`, `ManualTask`, `ManualSubmission` |
| Conversions et gains | `Conversion`, `ConversionEvent`, `Reward`, `RewardRule`, `RewardReversal` |
| Argent | `Wallet`, `LedgerAccount`, `LedgerTransaction`, `LedgerEntry`, `FinancialAdjustment`, `PayoutChannel`, `WithdrawalMethod`, `Withdrawal`, `WithdrawalEvent`, `PaymentTransaction`, `ExchangeRate`, `ReconciliationRun` |
| Risque et journaux | `FraudEvent`, `RiskAssessment`, `BlockedEntity`, `SecurityEvent`, `AuditLog`, `AdminLog`, `Dispute` |
| Communication | `Notification`, `NotificationPreference`, `PushSubscription`, `EmailLog`, `SupportTicket`, `SupportMessage`, `FaqEntry`, `ContentPage`, `ContactMessage`, `Testimonial`, `StatusIncident`, `StoredFile` |
| Croissance | `ReferralCode`, `Referral`, `ReferralReward`, `Campaign` |
| Système | `WebhookEvent`, `WebhookAttempt`, `ScheduledJob`, `SystemSetting`, `SettingHistory`, `FeatureFlag`, `ReportFile` |

Les identifiants sont des UUID v7, triables dans l'ordre de création.

## Montants

Tout montant est un entier `BigInt` en **micro-dollars** : 1 USD = 1 000 000.
Pas de flottant, donc pas d'arrondi qui dérive au fil des opérations ; la
précision au millionième couvre les commissions de partenaires les plus fines.
L'API écrit ces entiers en chaînes de caractères, car JSON ne sait pas
représenter un entier de cette taille sans perte. Les montants saisis
(retraits, ajustements, paramètres) sont des chaînes décimales en dollars, six
décimales au plus.

## Registre en partie double (CDC 9, 32)

Aucun solde ne se modifie directement. Chaque mouvement d'argent est une
opération (`LedgerTransaction`) composée d'écritures (`LedgerEntry`) au débit et
au crédit de comptes (`LedgerAccount`). Un solde est la conséquence des
écritures, jamais une valeur que l'on corrige. C'est ce qui permet de répondre
à tout moment à la question « d'où vient cet argent », et de détecter une
erreur au lieu de la masquer.

Comptes : `USER_PENDING`, `USER_AVAILABLE`, `USER_LOCKED` (un jeu par membre),
`PARTNER_UNCONFIRMED`, `PARTNER_RECEIVABLE` (par partenaire), et les comptes de
la plateforme `CASH`, `COMMISSION_UNCONFIRMED`, `COMMISSION`,
`RESERVE_UNCONFIRMED`, `RESERVE`, `WITHDRAWAL_FEES`, `PAYOUT_COSTS`,
`PROMOTION_EXPENSE`, `TASK_EXPENSE`, `ADJUSTMENTS`, `SETTLEMENT_VARIANCE`,
`CAPITAL`.

Garde-fous en base :

| Règle | Mécanisme |
|---|---|
| Une écriture porte un montant strictement positif | déclencheur avant insertion |
| Le solde d'un compte ne change que par une écriture ; un compte s'ouvre à zéro et ne se supprime pas | déclencheurs `ledger_entry_before_insert`, `ledger_account_guard` |
| Chaque opération est équilibrée (débits = crédits) | déclencheurs différés, vérifiés à la validation de la transaction |
| Écritures, opérations, journal d'audit et historique des paramètres ne se modifient ni ne se suppriment | déclencheur `forbid_change` |
| Un solde de membre ne devient jamais négatif, sauf le disponible lors d'une annulation de partenaire ou d'un ajustement approuvé | déclencheur avant insertion |
| Un seul paiement actif ou réussi par retrait | index unique partiel `payment_transactions_one_active` |
| Parts d'une récompense = brut ; montant net d'un retrait = montant moins frais | contraintes `CHECK` |

Côté code (`packages/core/src/ledger/ledger.ts`), chaque opération porte une clé
d'idempotence unique : la rejouer ne crée rien. Une erreur se corrige par une
nouvelle opération (contre-passation, ajustement), jamais en réécrivant le
passé. La tâche `ledger.check` contrôle chaque nuit l'équilibre, l'écart entre
solde et écritures, la cohérence des montants réservés et en attente, et les
doubles paiements ; elle suspend les retraits si elle trouve un écart.

## Paramètres versionnés

Les paramètres modifiables sans développeur vivent dans `SystemSetting` (clé,
valeur JSON). Leurs valeurs par défaut et leur type sont déclarés dans
`packages/core/src/platform/settings.ts` : une clé absente de la table prend sa
valeur par défaut. Chaque modification écrit en même temps une ligne
`SettingHistory` (avant, après, auteur, motif obligatoire), non modifiable.
Les pages de contenu (`ContentPage`) sont aussi versionnées : publier crée une
nouvelle version et une seule est courante par page et par langue.

## Migrations

| Commande | Usage |
|---|---|
| `npm run db:migrate` | développement : crée et applique une migration à partir du schéma (`prisma migrate dev`) |
| `npm run db:release` | mise en service : migrations puis données de référence. Une seule commande, car Railway lance la commande de préparation sans shell et ne comprend pas `&&` |
| `npm run db:deploy` | préproduction, production, CI : applique les migrations existantes, sans en créer (`prisma migrate deploy`) |
| `npm run db:generate` | régénère le client Prisma |
| `npm run status -w @taskora/database` | état des migrations appliquées |

La connexion utilisée est `DIRECT_DATABASE_URL`, ou `DATABASE_URL` si la
première est vide : un pooler de connexions ne convient pas aux migrations.

Règle de compatibilité : pendant un déploiement, l'ancienne version du code
tourne encore contre la nouvelle base. Une migration doit donc rester
compatible avec la version précédente : on ajoute une colonne, on s'en sert
dans une version suivante, on retire l'ancienne plus tard encore. Revenir en
arrière consiste à redéployer l'image précédente ; on ne défait jamais une
migration appliquée en production sans restauration testée.

Une règle de garde-fou (déclencheur, contrainte, index partiel) s'écrit à la
main dans une migration SQL, et se teste comme du code.

**Ne jamais lancer `prisma migrate reset` sur une base qui contient des
données.** La commande supprime toutes les tables, registre compris. Le registre
n'étant reconstituable à partir d'aucune autre source, une seule erreur de
cible suffit à perdre la trace de tout l'argent.

## Données de référence

`npm run db:seed` exécute `packages/database/dist/seed/run.js` : le paquet doit
donc être construit (`npm run build:backend`). L'amorçage est idempotent et
n'écrase rien :

- permissions : créées ou mises à jour (libellé, sensibilité) ;
- rôles : créés s'ils manquent ; une nouvelle permission n'est ajoutée qu'au
  rôle `ADMIN` ;
- pays, catégories, interrupteurs, moyens de retrait : créés s'ils manquent
  (interrupteurs : parrainage et niveaux actifs, vidéos et retraits en
  cryptomonnaie coupés ; moyens de retrait fermés et non confirmés) ;
- partenaire interne `taskora` actif, et les partenaires BitLabs, CPX Research,
  AdGem, Torox et Lootably au statut `DRAFT`, jamais modifiés s'ils existent ;
- FAQ seulement si elle est vide, pages de contenu seulement si elles manquent.

Le premier administrateur se crée avec `npm run admin:create`.

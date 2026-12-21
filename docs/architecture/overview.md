# Architecture

## Vue d'ensemble

```
Navigateur ──> web (Next.js, port 3000) ──/api/v1──> api (NestJS, port 4000) ──> PostgreSQL
                                                         │                         ▲
Partenaires ──rappels──> /api/v1/webhooks ───────────────┘                         │
                                                         └──> Redis (BullMQ) ──> workers
                                                                                   │
                                          Prestataires de paiement, SMTP, R2 <─────┘
```

Le navigateur ne parle qu'au domaine du site : `apps/web` réécrit `/api/v1/*`
vers l'API. Le cookie de session reste ainsi sur un seul domaine et la
protection CSRF peut se fier à l'origine. En production derrière Caddy,
`/api/*` va directement à l'API (voir `infrastructure/deployment`).

## Dépôt

| Dossier | Contenu |
|---|---|
| `apps/web` | Site public, espace membre, administration. Next.js 16, next-intl (FR/EN), Tailwind 4. |
| `apps/api` | API REST `/api/v1` (NestJS 12 sur Express 5). Mince : authentifie, valide, délègue à `@taskora/core`. |
| `packages/core` | Toutes les règles métier : comptes, missions, registre, retraits, antifraude, tâches programmées. Ne dépend pas de NestJS : une autre interface (application mobile, CLI) peut l'appeler. |
| `packages/database` | Schéma Prisma, migrations, données de référence. |
| `packages/shared` | Montants, pays, permissions, constantes partagés par le serveur et le navigateur. |
| `packages/validation` | Schémas zod communs à l'API et aux formulaires. |
| `packages/partner-engine` | Un adaptateur par réseau partenaire : synchronisation des offres, vérification des rappels (CDC 7). |
| `packages/payment-engine` | Connecteurs de paiement sortant (CDC 10, 11). |
| `packages/ui` | Composants d'interface (base shadcn/ui, Radix). |
| `workers/*` | Un point d'entrée par file BullMQ ; `workers/all.mjs` les réunit dans un processus. |
| `infrastructure/` | Image Docker, composition, proxy, supervision. |
| `scripts/` | Installation, développement, tests, sauvegarde, secrets, garde-fou de livraison. |
| `tests/` | Tests unitaires et d'intégration (PostgreSQL réel). |

`packages/core` n'était pas listé au CDC 18 : sans lui, les règles financières
auraient été dupliquées entre l'API et les workers, qui doivent appliquer
exactement les mêmes.

## Principes

- **Registre en partie double** (CDC 9) : un solde est la somme d'écritures
  équilibrées, jamais un champ que l'on modifie. Toute correction est une
  nouvelle écriture, approuvée et tracée.
- **Montants entiers** : micro-dollars en `BigInt`, transmis en chaînes. Aucun
  flottant ne touche l'argent.
- **Idempotence partout où l'argent bouge** : rappel partenaire (identifiant de
  transaction unique par partenaire), demande de retrait (`clientKey`), envoi
  de paiement (clé transmise au prestataire). Un paiement à l'issue inconnue
  est réconcilié, jamais relancé à l'aveugle (CDC 10, 32).
- **Validation à l'entrée** : chaque corps de requête passe par zod avant de
  toucher la base.
- **Tâches rejouables** (CDC 22) : chaque tâche programmée peut être relancée
  sans effet double ; un verrou empêche deux exécutions simultanées.
- **Configurable sans déploiement** : partenaires, pays, moyens de retrait,
  plafonds, répartition des gains et contenus se règlent dans
  l'administration ; chaque changement de réglage est historisé (CDC 16, 32).

## Tâches programmées

Heures en UTC. File BullMQ entre parenthèses.

| Tâche | Cadence | Rôle |
|---|---|---|
| `offers.sync` (offers) | toutes les 5 min | Synchronise les missions des partenaires arrivées à échéance. |
| `offers.retire` (offers) | toutes les 15 min | Retire les missions expirées ou disparues. |
| `partners.check` (offers) | toutes les 2 h | Contrôle la connexion aux partenaires. |
| `conversions.sweep` (conversions) | toutes les 5 min | Reprend les rappels partenaires non traités. |
| `rewards.release` (conversions) | toutes les 10 min | Rend disponibles les gains dont la retenue est échue. |
| `tasks.overdue` (conversions) | chaque heure | Signale les micro-tâches en attente d'examen depuis trop longtemps. |
| `payouts.reconcile` (payouts) | toutes les 10 min | Vérifie les paiements à l'issue incertaine. |
| `rates.refresh` (payouts) | toutes les 6 h | Relève et historise les taux de change (CDC 17). |
| `database.backup` (reports) | 02:15 | Sauvegarde la base vers un bucket, si `BACKUP_IN_WORKERS` est actif (Railway) ; sinon ne fait rien, `backup.sh` s'en charge. |
| `ledger.check` (payouts) | 02:30 | Contrôle l'équilibre du registre ; suspend les retraits en cas d'écart. |
| `fraud.assess` (fraud) | 03:00 | Réévalue le risque des comptes actifs. |
| `emails.retry` (notifications) | toutes les 10 min | Signale les e-mails en échec. |
| `privacy.requests` (reports) | 04:00 | Traite les exports et suppressions de données. |
| `support.close` (reports) | 04:30 | Ferme les demandes restées sans réponse du membre. |
| `privacy.retention` (reports) | 05:00 | Purge les données arrivées en fin de conservation. |
| `reports.daily` (reports) | 06:00 | Envoie le point quotidien à l'équipe. |
| `reports.monthly` (reports) | le 1er à 07:00 | Produit les rapports du mois écoulé. |

Sans Redis (développement seulement), l'API exécute ces tâches elle-même.

## Voir aussi

- [installation.md](installation.md) et [configuration.md](configuration.md)
- [../api/README.md](../api/README.md), [../database/README.md](../database/README.md), [../security/README.md](../security/README.md)
- [../../infrastructure/deployment/README.md](../../infrastructure/deployment/README.md)
- [../cdc-couverture.md](../cdc-couverture.md) : ce qui est fait, ce qui reste

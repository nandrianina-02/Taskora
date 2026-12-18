# API

API REST de Taskora (NestJS, `apps/api`). Elle sert le site et est conçue dès
maintenant pour la future application mobile : le code métier est dans
`packages/core`, les contrôleurs dans `apps/api/src/modules` ne font que
valider, appeler le métier et répondre.

La description complète des routes est dans [openapi.json](openapi.json).

## Conventions

### Adresses

- Préfixe : `/api/v1`. Le site relaie `/api/v1/*` vers l'API (réécriture Next.js),
  si bien qu'un navigateur n'appelle jamais une autre origine.
- Exceptions, servies **à la racine** de l'API, sans préfixe : `/health`,
  `/health/ready` et `/metrics`.

### Authentification

| Client | Mécanisme |
|---|---|
| Navigateur | cookie `taskora_session` posé à la connexion ; le jeton n'apparaît jamais dans le corps des réponses |
| Application mobile | en-tête `x-taskora-client: app` à la connexion : le jeton est rendu dans la réponse ; il est ensuite envoyé en `Authorization: Bearer <jeton>` |

Une route sans session renvoie 401 `UNAUTHENTICATED`. Une permission manquante
renvoie 403 `FORBIDDEN`, avec la liste dans `details.missing`. Sur
l'administration, en préproduction et en production, une session ouverte sans
double authentification reçoit 403 `MFA_REQUIRED`.

### CSRF

Hors `GET`, `HEAD` et `OPTIONS`, une requête authentifiée par cookie doit porter
`x-taskora-csrf: 1`, et son en-tête `Origin`, s'il est présent, doit être une
origine connue. Sinon : 403 `CSRF`. Une requête `Bearer` n'est pas concernée.

### Autres en-têtes

| En-tête | Rôle |
|---|---|
| `x-taskora-locale` | langue des textes rendus (`fr` ou `en`) |
| `x-request-id` | identifiant de requête, renvoyé dans la réponse et dans chaque erreur |
| `Retry-After` | renvoyé avec un 429 |

### Erreurs

Toutes les erreurs ont la même forme :

```json
{
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "Texte lisible, dans la langue de la requête",
    "details": {},
    "requestId": "..."
  }
}
```

- `code` est stable et sert à la logique du client ; `message` sert à
  l'affichage.
- Une validation refusée donne 422 `VALIDATION`, avec `details.issues` : liste de
  `{ path, message, code }`.
- Une erreur inattendue donne 500 `INTERNAL` sans rien révéler de l'intérieur ;
  le `requestId` permet de la retrouver dans les journaux.
- Autres codes génériques : 413 `FILE_TOO_LARGE` ou `PAYLOAD_TOO_LARGE`, 400
  `INVALID_JSON`, 503 `MAINTENANCE` (sauf pour l'équipe et les notifications
  entrantes).

### Pagination

Les listes acceptent `page` (1 à 5 000, par défaut 1) et `perPage` (1 à 100, par
défaut 20) et répondent `{ items, total, page, perPage }`.

### Montants

Les montants sont des entiers en micro-dollars (1 USD = 1 000 000), écrits en
**chaînes** dans le JSON (champs en `...Micros`) : un nombre JSON perdrait de la
précision. Les montants envoyés par le client sont des chaînes décimales en
dollars, par exemple `"12.50"`, six décimales au plus ; la virgule est acceptée.

### Idempotence des retraits

`POST /api/v1/withdrawals` exige une `clientKey` (8 à 80 caractères) produite
par le client pour chaque intention de retrait. Renvoyer la même clé rend le
retrait déjà créé au lieu d'en créer un second : un double clic ou une
reprise réseau sont sans effet.

### Limites de débit

600 requêtes par minute et par adresse IP sur toute l'API (sauf notifications
de partenaires et sondes), plus des limites par action : voir
[../security/README.md](../security/README.md). Dépassement : 429
`RATE_LIMITED` et `Retry-After`.

### Taille des requêtes

JSON : 1 Mo. Formulaires encodés : 100 ko. Notifications de partenaires : corps
brut conservé, 1 Mo.

## Routes par préfixe

Les contrôleurs sont dans `apps/api/src/modules` (et `modules/admin` pour
l'administration). Le nombre de chemins vient de `openapi.json`.

| Préfixe | Chemins | Contenu | Accès |
|---|---|---|---|
| `/auth` | 23 | inscription, confirmation d'adresse, connexion, double authentification, Google, mot de passe, sessions, appareils, journal de sécurité | public ou session |
| `/users` | 16 | profil, préférences, adresse e-mail, téléphone, identité, pays, avatar, export, suppression, avis | session |
| `/offers` | 8 | missions, historique, sondages personnels, démarrage, justificatifs, réponse aux micro-tâches | session |
| `/conversions` | 2 | conversions du membre | session |
| `/wallet` | 6 | soldes, opérations, export CSV, reçu PDF | session |
| `/withdrawals` | 9 | moyens disponibles, blocages, moyens enregistrés, devis, demandes, annulation, reçu | session |
| `/notifications` | 5 | liste, non lues, tout lire, abonnement push | session |
| `/support` | 5 | demandes, messages, pièces jointes, clôture | session |
| `/disputes` | 1 | contestations | session |
| `/referral` | 1 | code, lien, filleuls, bonus | session |
| `/files` | 1 | lecture d'un fichier par son titulaire ou l'équipe autorisée | session |
| `/public` | 11 | paramètres publics, statistiques, pays, catégories, moyens de retrait, avis, FAQ, pages, statut, contact | public |
| `/webhooks` | 3 | notifications des partenaires (`/webhooks/{partenaire}`), des prestataires de paiement (`/webhooks/payments/{prestataire}`), de vérification d'identité (`/webhooks/kyc`) | public, signature obligatoire, sans CSRF |
| `/admin` | 82 | administration | permissions de l'équipe |

Les préfixes de l'administration, avec la permission requise pour lire et pour
agir :

| Préfixe | Lecture | Actions |
|---|---|---|
| `/admin/overview`, `/admin/queues` | `dashboard.read` | |
| `/admin/analytics/{kind}` | `reports.read` | |
| `/admin/users` | `users.read` | `users.manage` (statut, notes, pays, sessions), `users.verify`, `roles.manage` |
| `/admin/tickets`, `/admin/disputes` | `support.read`, `disputes.read` | `support.reply`, `disputes.manage` |
| `/admin/partners` | `partners.read` | `partners.manage`, `partners.secrets` (clés) |
| `/admin/offers`, `/admin/tasks` | `offers.read` | `offers.manage`, `tasks.manage` |
| `/admin/submissions` | `submissions.review` | `submissions.review` |
| `/admin/conversions` | `conversions.read` | `conversions.manage` |
| `/admin/webhooks` | `partners.read` | rejeu : `system.manage` |
| `/admin/withdrawals` | `withdrawals.read` | `withdrawals.review`, `withdrawals.pay` (destination, envoi, constat) |
| `/admin/finance` | `finance.read`, `wallets.read` | `finance.manage`, `adjustments.request`, `adjustments.approve`, `settings.financial` (règles, moyens), `growth.manage` (campagnes) |
| `/admin/reports` | `reports.read` | |
| `/admin/fraud` | `fraud.read` | `fraud.manage` |
| `/admin/content` | `content.manage` | `content.manage` ; messages de contact : `support.read`, `support.reply` |
| `/admin/settings` | `settings.read` | `settings.manage` ; clés financières : `settings.financial` |
| `/admin/system` | `audit.read` (audit, accès) | `system.manage` (tâches planifiées) |

## Santé

Ces routes sont hors préfixe et hors description OpenAPI.

| Route | Réponse |
|---|---|
| `GET /health` | 200 `{ "status": "ok" }` tant que le processus répond |
| `GET /health/ready` | vérifie la base et Redis (ou le stockage en mémoire) ; 503 si l'un des deux est dégradé |

Derrière le proxy de production, seules les routes `/api/*` sont publiques :
`/health`, `/health/ready` et `/metrics` ne se consultent que depuis le réseau
interne. Une sonde externe vise la page d'accueil et `/api/v1/public/status`.

## Métriques

`GET /metrics`, au format Prometheus. L'accès exige
`Authorization: Bearer <INTERNAL_TOKEN>` ; sans jeton valide la réponse est 404.
En préproduction et en production, sans `INTERNAL_TOKEN` configuré, la route
répond toujours 404. En développement, sans jeton configuré, elle est ouverte.

Outre les compteurs HTTP et la mémoire du processus, elle expose des jauges
métier : notifications de partenaires en attente, retraits ouverts, paiements
à l'issue inconnue, anomalies et âge du dernier contrôle du registre, tâches
planifiées en échec, partenaires en échec, e-mails en échec sur la dernière
heure, retraits suspendus.

## Description OpenAPI

`docs/api/openapi.json` est produit par `apps/api/src/openapi.ts`, qui construit
l'application avec une configuration factice, sans base ni Redis : la
description ne dépend que du code et peut être régénérée en intégration
continue.

```
npm run build:backend
npm run openapi -w @taskora/api
```

En développement et en préproduction, la description est aussi servie par
l'API elle-même : interface sur `/api/docs`, JSON sur `/api/docs.json`. Elle
n'est pas servie en production.

Les routes de santé et de métriques en sont exclues volontairement.

## Pour l'application mobile

- S'authentifier avec `x-taskora-client: app` et `Authorization: Bearer`, sans
  cookie ni en-tête CSRF.
- Générer une `clientKey` par intention de retrait et la conserver jusqu'à la
  réponse.
- Traiter les montants comme des chaînes jusqu'à l'affichage.
- Ne s'appuyer que sur `error.code`, jamais sur le texte.

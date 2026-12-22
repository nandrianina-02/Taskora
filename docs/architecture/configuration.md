# Configuration

Toute la configuration passe par des variables d'environnement. La source de
vérité est `packages/core/src/platform/config.ts` : l'API et les workers
refusent de démarrer si une valeur manque ou est invalide, et le message liste
chaque variable fautive.

Fichiers modèles : `.env.example` (développement, commenté ligne à ligne),
`.env.staging.example`, `.env.production.example`. Le fichier `.env` n'est
jamais versionné. Un jeu de secrets par environnement :
`npm run secrets:generate`.

Les réglages métier (répartition des gains, plafonds de retrait, pays,
partenaires, moyens de retrait, contenus) ne sont **pas** des variables : ils
se règlent dans l'administration et chaque changement est historisé.

## Exigences par environnement

| Variable | development | staging | production |
|---|---|---|---|
| `DATABASE_URL`, `HASH_SECRET`, `ENCRYPTION_KEYS` | requis | requis | requis |
| `REDIS_URL` | facultatif | requis | requis |
| `WEB_URL`, `API_URL` en `https://` | non | requis | requis |
| `SMTP_URL`, `BREVO_API_KEY` ou `GMAIL_REFRESH_TOKEN` | facultatif (journal) | l'un des trois | l'un des trois |
| `R2_BUCKET` et identifiants R2 | facultatif (disque local) | facultatif | requis |
| `TURNSTILE_SECRET_KEY`, `TURNSTILE_SITE_KEY` | facultatif | facultatif | requis |
| `INTERNAL_TOKEN` | facultatif | conseillé | requis |
| Adaptateur partenaire `sandbox` | autorisé | autorisé | refusé |

## Par processus

| Variable | api | workers | web | Rôle |
|---|---|---|---|---|
| `APP_ENV` | x | x | x | `development`, `test`, `staging` ou `production`. |
| `LOG_LEVEL` | x | x | | Niveau du journal pino. |
| `WEB_URL` | x | x | x | Adresse publique du site ; sert aux liens des courriels et à l'origine autorisée. |
| `API_URL` | x | x | x | Adresse publique de l'API. |
| `API_INTERNAL_URL` | | | x | Adresse de l'API vue du serveur web. **Figée à la construction** du site (réécritures Next). |
| `NEXT_PUBLIC_WEB_URL` | | | x | Adresse publique inscrite dans les pages, à la construction. |
| `API_PORT` | x | | | Port d'écoute (4000). |
| `API_HOST` | x | | | Adresse d'écoute (`0.0.0.0`) ; `::` pour écouter aussi en IPv6, comme l'exige le réseau privé de Railway. |
| `ALLOWED_ORIGINS` | x | | | Origines supplémentaires, séparées par des virgules. |
| `TRUST_PROXY` | x | | | Nombre exact de répartiteurs devant l'API. Trop haut, un client peut choisir son adresse IP. |
| `GEO_HEADER` | x | | | En-tête du pays posé par le CDN (`cf-ipcountry`). |
| `DATABASE_URL` | x | x | | PostgreSQL. |
| `DIRECT_DATABASE_URL` | migrations | | | Connexion directe si `DATABASE_URL` passe par un répartiteur de connexions. |
| `DATABASE_POOL` | x | x | | Taille du pool (2 à 100). |
| `REDIS_URL` | x | x | | Files BullMQ et limites de débit. Persistance AOF, `noeviction`. |
| `HASH_SECRET` | x | x | | Empreintes d'appareils et de destinations. **Jamais changé** après la mise en service : les empreintes existantes deviendraient méconnaissables. |
| `ENCRYPTION_KEYS` | x | x | | Trousseau `id:clé`, la première chiffre. Rotation : `npm run secrets:rotate`. |
| `INTERNAL_TOKEN` | x | | | Jeton de `/metrics` (route interne, hors préfixe `/api/v1`). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | x | | | Connexion Google. Retour : `${WEB_URL}/api/v1/auth/google/callback`. |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | x | | | Protection anti-robot des formulaires publics. |
| `SMTP_URL`, `MAIL_FROM` | x | x | | Courriels. |
| `BREVO_API_KEY` | x | x | | Courriels par l'API HTTPS de Brevo, prioritaire sur `SMTP_URL` ; pour un hébergeur qui ferme SMTP (Railway hors Pro). L'adresse de `MAIL_FROM` doit être un expéditeur validé chez Brevo. |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` | x | x | | Courriels par l'API Gmail, prioritaire sur Brevo et SMTP : la voie gratuite sans nom de domaine. Jeton obtenu par `node scripts/gmail-token.mjs` (client OAuth « Application de bureau », permission `gmail.send` seule). `MAIL_FROM` doit être l'adresse du compte Gmail autorisé. Plafond d'un compte personnel : quelques centaines d'envois par jour. |
| `SUPPORT_EMAIL` | x | | | Adresse de contact affichée. |
| `ALERT_EMAIL` | x | x | | Alertes d'exploitation et point quotidien. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | x | x | | Stockage privé des fichiers. |
| `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE` | x | x | | Tout stockage compatible S3 (bucket Railway, MinIO) à la place de R2 : l'adresse remplace celle déduite de `R2_ACCOUNT_ID`, les clés restent dans `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` et `R2_BUCKET`. |
| `LOCAL_STORAGE_DIR` | x | x | | Stockage sur disque sans R2 (développement). |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | x | x | | Notifications push. |
| `SENTRY_DSN` | x | x | | Suivi des erreurs. |
| `IP_REPUTATION_URL`, `IP_REPUTATION_KEY` | x | x | | Réputation des adresses IP. Un VPN n'est qu'un signal (CDC 12). |
| `FX_URL` | | x | | Source des taux de change. |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | x | x | | Passerelle SMS : vérification du téléphone, alertes. |
| `KYC_PROVIDER`, `KYC_START_URL`, `KYC_WEBHOOK_SECRET` | x | | | Vérification d'identité déléguée. |
| `PAYPAL_*` | x | x | | PayPal Payouts. Inéligible pour Madagascar. |
| `AIRTEL_*`, `AIRTEL_CONFIRMED` | x | x | | Airtel Money. Inactif tant que `AIRTEL_CONFIRMED` n'est pas vrai. |
| `COOKIE_SECURE` | x | | | Force l'attribut `Secure` ; par défaut, vrai si `WEB_URL` est en HTTPS. |
| `INLINE_JOBS` | x | | | Exécute les tâches dans l'API même avec Redis (développement). |

## Sauvegardes

Lues par `npm run db:backup`, `infrastructure/deployment/backup.sh` et
`npm run db:restore-test` : `BACKUP_DIR`, `BACKUP_KEEP_DAYS`,
`BACKUP_R2_BUCKET`, `BACKUP_R2_KEEP_DAYS` (rien n'est effacé sur R2 sans
elle), `RESTORE_SERVER_URL`.

Sauvegarde par les workers (tâche `database.backup`, 02:15 UTC), pour un
hébergeur sans tâche système comme Railway : `BACKUP_IN_WORKERS=true`, avec
`BACKUP_R2_BUCKET` obligatoire, et `BACKUP_R2_ACCESS_KEY_ID` /
`BACKUP_R2_SECRET_ACCESS_KEY` quand ce bucket a ses propres clés (sinon celles
de `R2_*`). Laisser désactivé quand `backup.sh` est programmé, pour ne pas
sauvegarder deux fois. Voir
[../database/backups.md](../database/backups.md).

## Composition Docker

`infrastructure/docker/compose.yml` lit en plus `POSTGRES_PASSWORD`,
`SITE_DOMAIN`, `TASKORA_IMAGE` et `TASKORA_TAG`.

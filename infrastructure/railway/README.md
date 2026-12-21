# Déploiement sur Railway

Alternative à l'hôte Docker Compose de `infrastructure/deployment/` : même
image, mêmes variables, sans serveur à administrer. Pensé d'abord pour la
préproduction.

## Services

| Service | Fichier de configuration | Rôle |
|---|---|---|
| `postgres` | base gérée Railway | PostgreSQL |
| `redis` | base gérée Railway | files et limites de débit |
| `api` | `infrastructure/railway/api.json` | API ; migrations et données de référence avant chaque mise en service |
| `workers` | `infrastructure/railway/workers.json` | tâches planifiées et files |
| `web` | `infrastructure/railway/web.json` | site ; seul service exposé publiquement |
| `fichiers` | bucket Railway | justificatifs et pièces jointes (compatible S3) |

Railway ne choisit pas de cible dans un Dockerfile : les trois services
construisent la même image et ne diffèrent que par leur commande de démarrage.
Les fichiers JSON décrivent le réglage attendu de chaque service (commande, contrôle de santé, préparation) ; il a été appliqué service par service, ils ne sont pas lus par Railway. Les modifier ne change rien au déploiement tant que le réglage n'est pas reporté sur le service.

Le site relaie `/api/v1` vers l'API par le réseau privé (`API_INTERNAL_URL`) :
l'API n'a pas d'adresse publique, et `API_URL` vaut l'adresse du site.

## Variables

Communes à `api`, `workers` et `web` (variables partagées de l'environnement) :

| Variable | Valeur |
|---|---|
| `APP_ENV` | `staging` |
| `WEB_URL`, `API_URL` | adresse publique du site, en `https://` |
| `NEXT_PUBLIC_WEB_URL` | même adresse ; lue à la construction du site |
| `API_INTERNAL_URL` | `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:4000` ; lue à la construction du site |
| `DATABASE_URL`, `DIRECT_DATABASE_URL` | `${{postgres.DATABASE_URL}}` |
| `REDIS_URL` | `${{redis.REDIS_URL}}` |
| `HASH_SECRET`, `ENCRYPTION_KEYS`, `INTERNAL_TOKEN` | `npm run secrets:generate`, un jeu propre à l'environnement |
| `SMTP_URL`, `MAIL_FROM` | messagerie, obligatoire hors développement |
| `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_REGION` | identifiants du bucket Railway |
| `TRUST_PROXY` | `2` (périphérie Railway puis site) |

Propre à `api` : `API_HOST=::` (le réseau privé de Railway passe par IPv6) et `PORT=4000`.
Propre à `web` : `PORT=3000`.

La commande de préparation de `api` est `npm run db:release` : Railway l'exécute sans shell, si bien qu'un `&&` écrit directement y serait passé comme simple argument et les données de référence ne seraient jamais ajoutées.

Railway contrôle la santé d'un service sur le port de sa variable `PORT`, 8080 par défaut. Sans elle, le contrôle échoue alors que le service répond sur son propre port, et le déploiement est annulé.

## Ordre de mise en service

1. Créer le projet, l'environnement, Postgres, Redis et le bucket.
2. Créer `api`, `workers` et `web` depuis le dépôt GitHub, avec leur fichier de
   configuration.
3. Renseigner les variables, puis générer le domaine public de `web`
   (port 3000) et reporter son adresse dans `WEB_URL`, `API_URL` et
   `NEXT_PUBLIC_WEB_URL`.
4. Déployer `api` d'abord (migrations), puis `workers` et `web`.
5. Créer le premier compte administrateur :
   `railway ssh --service api`, puis `npm run admin:create` dans le conteneur
   (`railway run` exécuterait le script sur votre poste, où l'adresse privée de
   la base ne répond pas).

Les sauvegardes quotidiennes de `backup.sh` supposent un hôte Docker : sur
Railway, activer les sauvegardes du volume Postgres et faire un test de
restauration (`docs/database/backups.md`).

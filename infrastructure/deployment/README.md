# Déploiement

Taskora tourne en quatre processus, construits depuis une seule image
(`infrastructure/docker/Dockerfile`) :

| Processus | Commande | Rôle |
|---|---|---|
| `migrate` | `npm run db:deploy && npm run db:seed` | Applique les migrations et ajoute les données de référence manquantes. Se lance une fois, avant les autres. |
| `api` | `node apps/api/dist/main.js` | API `/api/v1`, rappels des partenaires, port 4000. |
| `workers` | `node workers/all.mjs` | Toutes les files BullMQ et les tâches programmées. Une seule instance suffit au démarrage. |
| `web` | `npm run start -w @taskora/web` | Site public, espace membre, administration. Port 3000. |

Services externes : PostgreSQL 16 ou plus, Redis 7 (persistance AOF,
`maxmemory-policy noeviction`, exigé par BullMQ), stockage R2, messagerie SMTP,
Cloudflare Turnstile, Sentry.

## Deux topologies

### A. Un serveur, Docker Compose

Le plus simple, adapté à la préproduction et au lancement.

```sh
cp .env.production.example infrastructure/docker/.env   # puis le remplir
# Ajouter dans ce même fichier :
#   POSTGRES_PASSWORD=...   (long, aléatoire)
#   SITE_DOMAIN=taskora.example
docker compose -f infrastructure/docker/compose.yml --profile proxy up -d --build
```

- Caddy (`infrastructure/deployment/Caddyfile`) obtient le certificat TLS et
  envoie `/api/*` directement à l'API, le reste au site.
- Dans ce cas `API_URL` peut valoir `WEB_URL` : l'API répond sous le même
  domaine.
- `TRUST_PROXY=1` sans CDN, `2` derrière Cloudflare. Une valeur trop haute
  laisse un client choisir son adresse IP, ce qui fausse l'antifraude et les
  limites de débit.
- Sans Cloudflare, aucun en-tête ne donne le pays : `GEO_HEADER` reste lu mais
  vide, et le pays du profil sert seul au filtrage des missions.

### B. Site sur Vercel, API et workers sur un serveur

- Projet Vercel avec `apps/web` pour répertoire racine.
- Variables de construction **et** d'exécution : `NEXT_PUBLIC_WEB_URL`,
  `WEB_URL`, `APP_ENV`, `API_INTERNAL_URL` (adresse publique de l'API, par
  exemple `https://api.taskora.example`). Next fige les réécritures `/api/v1`
  à la construction : changer `API_INTERNAL_URL` impose de reconstruire.
- Le navigateur ne parle qu'au domaine du site ; le cookie de session reste sur
  ce domaine. L'API doit accepter ce domaine dans `WEB_URL`.
- Sur le serveur : `compose.yml` sans le service `web`, ou les images `api`,
  `workers` et `migrate` lancées par l'orchestrateur choisi.
- `TRUST_PROXY` compte alors Vercel et le proxy du serveur.

## Ordre d'une mise en production

1. Sauvegarde : `npm run db:backup -- --label avant-<version>`.
2. `migrate`. Une migration qui échoue arrête tout : rien d'autre ne démarre.
3. `api`, puis `workers`, puis `web`.
4. Contrôles : `GET /health/ready` répond 200 sur le réseau interne, la page
   d'accueil s'affiche, `/metrics` ne signale ni retrait bloqué ni écart de
   registre.

Les migrations sont écrites pour être compatibles avec la version précédente du
code pendant le déploiement (ajout de colonne, puis usage, puis retrait dans une
version suivante). Revenir en arrière consiste à redéployer l'image précédente ;
on ne défait jamais une migration appliquée en production sans restauration
testée.

## Flux GitHub Actions

| Flux | Déclencheur | Effet |
|---|---|---|
| `ci.yml` | Chaque modification | Types, lint, textes, tests unitaires et d'intégration (PostgreSQL réel), construction du site et de l'image. |
| `deploy-staging.yml` | CI réussie sur `main` | Publie les images sur GHCR puis appelle `STAGING_DEPLOY_HOOK` avec `{"tag": "staging-<sha>"}`. |
| `deploy-production.yml` | Manuel uniquement | Garde-fou financier, approbation de l'environnement `production`, réétiquetage des images vérifiées en préproduction, appel de `PRODUCTION_DEPLOY_HOOK`, étiquette git `production-<date>`. |

À configurer dans le dépôt GitHub :

- Environnements `staging` et `production` ; sur `production`, au moins une
  personne approbatrice autre que l'auteur du déploiement.
- Variables : `STAGING_WEB_URL`, `PRODUCTION_WEB_URL`, et
  `*_API_INTERNAL_URL` si l'API n'est pas joignable en `http://api:4000`.
- Secrets : `STAGING_DEPLOY_HOOK`, `PRODUCTION_DEPLOY_HOOK`.

Le crochet est une adresse HTTPS du serveur, protégée par un jeton, qui lance
`TASKORA_IMAGE=ghcr.io/<compte>/<dépôt> infrastructure/deployment/deploy.sh <tag>`.
Un petit récepteur comme `webhook` (adnanh/webhook) suffit ; on peut aussi
remplacer l'étape par une connexion SSH. `deploy.sh` sauvegarde la base, applique
les migrations, puis seulement redémarre les processus.

## Sauvegarde quotidienne

`backup.sh` sauvegarde la base depuis l'hôte : `pg_dump` dans le conteneur de
la base, puis empreinte, droits, copie vers R2 et rotation par
`scripts/backup.mjs` dans l'image `migrate` de la version en service. À
programmer avec cron sous le compte qui exploite Taskora :

```
15 2 * * * /opt/taskora/infrastructure/deployment/backup.sh >> /var/log/taskora-backup.log 2>&1
```

Détails et restauration : [../../docs/database/backups.md](../../docs/database/backups.md).

## Changements financiers : jamais de déploiement automatique (CDC 27)

Le déploiement de production est manuel (`.github/workflows/deploy-production.yml`)
et `scripts/release-guard.mjs` liste les fichiers sensibles touchés depuis la
dernière version livrée : registre, portefeuille, retraits, gains, paiements,
partenaires, antifraude, migrations. S'il en trouve, le déploiement exige la
confirmation explicite `CHANGEMENT_FINANCIER_VALIDE` et la relecture
d'une deuxième personne via l'environnement protégé.

## Voir aussi

- [production.md](production.md) : liste de contrôle avant ouverture.
- [staging.md](staging.md) : préproduction.
- [../monitoring/README.md](../monitoring/README.md) : supervision et alertes.
- [../../docs/database/backups.md](../../docs/database/backups.md) : sauvegardes et restauration.

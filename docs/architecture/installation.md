# Installation d'un poste de développement

## Prérequis

- Node.js 22.13 ou plus récent (24 recommandé, celui de l'image Docker).
- PostgreSQL 16, 17 ou 18 installé localement (seuls les binaires servent :
  le dépôt lance sa propre instance), **ou** Docker.
- Redis : facultatif en développement. Sans lui, l'API exécute aussi les
  tâches programmées.

## Mise en route

```sh
npm install
npm run setup     # .env avec des secrets neufs, base, migrations, données de référence
npm run dev       # backend en compilation continue, API sur :4000, site sur :3000
```

`npm run setup` ne supprime rien et peut être relancé. Il démarre un
PostgreSQL propre au dépôt sur le port 5544 (données dans `.local/pg`) quand
`DATABASE_URL` le désigne. Si les binaires ne sont pas trouvés, indiquer leur
dossier dans `PG_BIN`, ou utiliser Docker :

```sh
docker compose -f infrastructure/docker/compose.dev.yml up -d
# puis dans .env :
# DATABASE_URL=postgresql://taskora:taskora@localhost:5544/taskora
# REDIS_URL=redis://localhost:6379
```

Arrêter la base du dépôt : `npm run db:local:stop`.

## Premier compte de l'équipe

```sh
npm run admin:create -- --email vous@exemple.com
```

Le mot de passe est lu dans `TASKORA_ADMIN_PASSWORD`, ou généré et affiché une
seule fois. Hors développement, l'administration exige la double
authentification : elle se règle à la première connexion.

## Courriels en développement

Sans `SMTP_URL`, les courriels (vérification d'adresse, réinitialisation) sont
écrits dans le journal de l'API, lien compris. Pour un rendu réel, pointer
`SMTP_URL` vers une boîte de capture locale (Mailpit, par exemple).

## Missions de test

Hors production, l'adaptateur `sandbox` produit des conversions signées
fictives, pour parcourir toute la chaîne (gain, retenue, crédit, retrait) sans
partenaire réel. Il est refusé en production : aucune conversion inventée
n'y est possible (CDC 32).

## Vérifications

| Commande | Contenu |
|---|---|
| `npm run typecheck` | Types du backend, du site et de la bibliothèque d'interface. |
| `npm run lint` | ESLint, sans exception. |
| `npm run check:i18n` | Mêmes clés en français et en anglais, mêmes variables, aucun texte vide. |
| `npm run test:unit` | Tests sans base. |
| `npm run test:integration` | Tests sur une base PostgreSQL créée pour l'occasion puis supprimée ; aucune base existante n'est touchée. `TEST_DATABASE_URL` désigne un autre serveur si besoin. |
| `npm run test:e2e` | Parcours complet dans Chrome, API et site lancés. Voir l'en-tête de `scripts/e2e.mjs`. |
| `npm run check` | Tout sauf le parcours e2e. À faire passer avant chaque fusion. |

Ne jamais lancer `prisma migrate reset` sur une base qui contient des données :
la commande vide la base.

## Dépannage

- **Port 4000 occupé au redémarrage de l'API (Windows)** : la connexion
  précédente reste quelques minutes en `TIME_WAIT`. Attendre, ou changer
  `API_PORT`.
- **« Configuration invalide »** au démarrage : le message liste chaque
  variable fautive. Voir [configuration.md](configuration.md).
- **Pages publiques vides** : l'API n'est pas joignable depuis le site ;
  vérifier `API_INTERNAL_URL` ou `API_URL`.

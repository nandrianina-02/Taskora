# Taskora

Plateforme de micro-tâches et de récompenses : les membres accomplissent des
missions proposées par des réseaux partenaires ou par l'équipe, sont crédités
en dollars dans un registre comptable, puis retirent leurs gains par mobile
money, PayPal ou cryptomonnaie. Madagascar d'abord, d'autres pays ensuite.
Interface en français et en anglais.

Le cahier des charges v1.0 fait foi ; [docs/cdc-couverture.md](docs/cdc-couverture.md)
indique ce qui en est fait, ce qui reste et ce qui dépend de l'exploitant.

## Démarrer

```sh
npm install
npm run setup     # .env, base locale, migrations, données de référence
npm run dev       # API sur :4000, site sur :3000
npm run admin:create -- --email vous@exemple.com
```

Détails et dépannage : [docs/architecture/installation.md](docs/architecture/installation.md).

## Vérifier

```sh
npm run check     # types, lint, textes FR/EN, tests unitaires et d'intégration
```

## Ce qu'on ne fait jamais (CDC 32)

- Simuler un paiement réel, inventer une conversion, créditer sans validation.
- Modifier un solde directement : tout passe par des écritures équilibrées.
- Payer deux fois : chaque paiement porte une clé d'idempotence, et une issue
  inconnue est réconciliée avant toute relance.
- Afficher une mission hors des pays où elle est disponible.
- Rémunérer des visionnages ou des clics avec AdMob.
- Bloquer définitivement un compte sans revue humaine et voie de contestation.
- Exposer une clé : les identifiants des partenaires sont chiffrés au repos,
  ceux des prestataires restent dans l'environnement du serveur, et aucun
  n'est renvoyé au navigateur.
- Déployer automatiquement en production un changement financier.

## Documentation

| Sujet | Où |
|---|---|
| Architecture, tâches programmées | [docs/architecture/overview.md](docs/architecture/overview.md) |
| Configuration | [docs/architecture/configuration.md](docs/architecture/configuration.md) |
| Maintenance, incidents | [docs/architecture/maintenance.md](docs/architecture/maintenance.md) |
| API | [docs/api/README.md](docs/api/README.md), [docs/api/openapi.json](docs/api/openapi.json) |
| Partenaires | [docs/integrations/partners.md](docs/integrations/partners.md) |
| Paiements | [docs/integrations/payments.md](docs/integrations/payments.md) |
| Sécurité | [docs/security/README.md](docs/security/README.md) |
| Base de données, sauvegardes | [docs/database/README.md](docs/database/README.md), [docs/database/backups.md](docs/database/backups.md) |
| Déploiement | [infrastructure/deployment/README.md](infrastructure/deployment/README.md) |
| Supervision | [infrastructure/monitoring/README.md](infrastructure/monitoring/README.md) |
| Guide du membre | [docs/user-guides/membre.md](docs/user-guides/membre.md) |
| Guide de l'administration | [docs/user-guides/administration.md](docs/user-guides/administration.md) |

## Organisation

```
apps/web            site public, espace membre, administration (Next.js)
apps/api            API REST /api/v1 (NestJS)
packages/core       règles métier, indépendantes du framework
packages/database   schéma Prisma, migrations, données de référence
packages/*          montants et constantes, validation, partenaires, paiements, interface
workers/*           files de tâches (BullMQ)
infrastructure/     Docker, déploiement, supervision
scripts/            installation, tests, sauvegardes, secrets, garde-fou de livraison
```

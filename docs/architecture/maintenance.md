# Maintenance (CDC 28)

## Routine

| Fréquence | Tâche | Comment |
|---|---|---|
| Chaque jour | Lire le point quotidien envoyé à `ALERT_EMAIL` | Tâche `reports.daily`, 06:00 UTC. |
| Chaque jour | Traiter les retraits en revue et les micro-tâches en attente | Administration. Une soumission en retard déclenche une alerte (`tasks.overdue`). |
| Chaque jour | Vérifier qu'aucun paiement n'est à l'issue inconnue | Métrique `taskora_payments_unknown`, écran des retraits. |
| Chaque semaine | Rejouer les rappels partenaires en échec, après correction | Administration, rappels partenaires. Le rejeu ne crédite jamais deux fois. |
| Chaque semaine | Revoir les signalements antifraude ouverts | Aucune suspension définitive sans revue humaine (CDC 12, 32). |
| Chaque mois | Test de restauration | `npm run db:restore-test`. Une sauvegarde jamais restaurée n'est qu'un espoir. |
| Chaque mois | Rapprocher la réserve et les sommes dues aux membres | Administration, finance ; rapports mensuels (`reports.monthly`). |
| Chaque mois | Mettre à jour les dépendances | `npm outdated`, puis une mise à jour par lot, `npm run check`, passage en préproduction. Les correctifs de sécurité n'attendent pas le mois. |
| Chaque trimestre | Relire la documentation des partenaires et des prestataires | Un changement de format de rappel ou de signature casse les crédits en silence. |
| Chaque année | Rotation de la clé de chiffrement | `npm run secrets:rotate`, en deux temps (voir l'en-tête du script). |

## Incidents

1. **Qualifier** : l'argent est-il en jeu (crédit faux, paiement double,
   registre déséquilibré) ? Si oui, suspendre les retraits (réglage
   `withdrawals.paused`) avant toute autre chose. Le contrôle nocturne du
   registre le fait seul en cas d'écart.
2. **Tracer** : l'identifiant de requête (`requestId`) de chaque erreur relie la
   réponse, le journal et Sentry.
3. **Corriger** : jamais en modifiant un solde ou une écriture. Une correction
   est un ajustement, approuvé et tracé ; une conversion fausse est annulée par
   réversion justifiée (CDC 8.3, 9).
4. **Rouvrir** les retraits seulement quand chaque écart est expliqué.
5. **Informer** les membres touchés (notification, page de statut) et écrire un
   compte rendu : cause, effet, correction, mesure qui évite la récidive.

## Ajouter un partenaire, un pays, un moyen de retrait (CDC 32)

- **Partenaire d'un réseau connu** : créer la fiche dans l'administration,
  saisir les identifiants (chiffrés au repos), tester en préproduction, activer.
- **Nouveau réseau** : un adaptateur dans `packages/partner-engine/src/adapters`
  (synchronisation, vérification du rappel, correspondance des statuts), ou
  l'adaptateur configurable si le réseau suit un format courant. Aucun
  changement dans `packages/core`.
- **Pays** : activer dans l'administration, vérifier les moyens de retrait
  autorisés et les textes juridiques pour ce pays.
- **Moyen de retrait** : un canal se crée en traitement manuel dans
  l'administration. Pour l'automatiser, un connecteur dans
  `packages/payment-engine/src/providers`, puis activation après confirmation
  écrite du prestataire.

## Mise à jour d'un composant

- **Node** : suivre la version de l'image (`infrastructure/docker/Dockerfile`)
  et `engines` dans `package.json`.
- **PostgreSQL** : version majeure par sauvegarde et restauration testée, en
  préproduction d'abord.
- **Prisma** : `npm run db:generate` après chaque mise à jour ; relire les
  notes de version pour les changements de migration.
- **Next.js, NestJS** : passer `npm run check`, construire le site, parcourir
  le parcours e2e en développement.

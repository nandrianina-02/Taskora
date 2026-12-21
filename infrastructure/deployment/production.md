# Production : liste de contrôle

À cocher avant d'ouvrir les inscriptions. Chaque ligne bloque l'ouverture.

## Configuration

- [ ] Secrets neufs, propres à la production : `npm run secrets:generate`.
      `HASH_SECRET` ne pourra jamais être changé ensuite (il produit des
      empreintes comparées sans déchiffrement) : le conserver dans un
      coffre-fort, avec une copie hors ligne.
- [ ] `APP_ENV=production`, `WEB_URL` et `API_URL` en `https://`.
      L'API refuse de démarrer sinon.
- [ ] `TRUST_PROXY` égal au nombre exact de répartiteurs devant l'API.
- [ ] `INTERNAL_TOKEN` défini : il protège `/metrics`.
- [ ] PostgreSQL géré, connexion chiffrée, sauvegardes de l'hébergeur actives
      **en plus** de `npm run db:backup`.
- [ ] Redis persistant (AOF), `noeviction`, non exposé sur Internet.
- [ ] Stockage R2 : compartiment privé. Les justificatifs et pièces jointes ne
      sont servis que par l'API, après contrôle des droits.
- [ ] SMTP avec SPF, DKIM et DMARC sur le domaine d'envoi.
- [ ] Turnstile : clés du domaine de production.
- [ ] Sentry : `SENTRY_DSN` pour l'API et les workers.

## Comptes et accès

- [ ] Compte administrateur créé par `npm run admin:create -- --email ...`,
      double authentification activée à la première connexion
      (l'administration est fermée sans elle hors développement).
- [ ] Rôles attribués au plus juste : un modérateur ou un agent de support ne
      modifie jamais un solde ni ne valide un paiement (CDC 2).
- [ ] Accès au serveur par clé SSH seulement, pare-feu fermé sauf 80 et 443.

## Argent

- [ ] Partenaires : chacun reste en brouillon tant que le contrat, la clé de
      rappel et le test de bout en bout ne sont pas faits. Voir
      `docs/integrations/partners.md`.
- [ ] Moyens de retrait : chaque canal reste inactif tant que le prestataire
      n'a pas confirmé **par écrit** qu'il autorise les paiements sortants vers
      ce pays. Voir `docs/integrations/payments.md`. Le traitement manuel reste
      disponible et tracé.
- [ ] Réserve de trésorerie alimentée avant le premier retrait : le tableau
      Finance de l'administration en montre le niveau.
- [ ] Taux de change : `FX_URL` joignable, premier relevé visible dans
      l'administration.

## Juridique

- [ ] Identité légale de l'exploitant renseignée (réglage `platform.legalName`
      et coordonnées) : elle apparaît dans les CGU, la confidentialité et les
      reçus.
- [ ] CGU, politique de confidentialité, cookies, récompenses, retraits et
      règles antifraude relues par un juriste pour chaque pays ouvert.
- [ ] Formalités de protection des données de chaque pays ouvert, à vérifier
      avec le juriste (Madagascar : loi n° 2014-038 et Commission Malagasy sur
      l'Informatique et des Libertés).

## Exploitation

- [ ] Supervision branchée (`infrastructure/monitoring`) et alertes reçues par
      une personne joignable.
- [ ] Sauvegarde quotidienne programmée (`infrastructure/deployment/backup.sh` dans cron, `BACKUP_R2_BUCKET` et `BACKUP_R2_KEEP_DAYS` renseignés) et **un test de restauration réussi**
      (`npm run db:restore-test`).
- [ ] Page de statut publique vérifiée (`/fr/status`).
- [ ] Procédure d'incident connue : qui coupe les retraits (réglage
      `withdrawals.paused`), qui prévient les membres.

# Sauvegardes et restauration (CDC 27.2)

Une sauvegarde contient toute la base : comptes, identités, adresses e-mail,
historique financier. C'est une donnée personnelle au même titre que la base
elle-même, et elle se protège de la même façon.

## Sauvegarder : `npm run db:backup`

Script : `scripts/backup.mjs`.

```
npm run db:backup
npm run db:backup -- --label avant-migration
```

| Élément | Comportement |
|---|---|
| Source | `DIRECT_DATABASE_URL`, ou `DATABASE_URL` si la première est vide |
| Outil | `pg_dump` du système, sinon celui trouvé par `scripts/pg-local.mjs` ; `PG_DUMP` impose un chemin |
| Format | format personnalisé de `pg_dump` (`--format=custom`, compression 6), sans propriétaire ni droits : restauration sélective possible, sur un serveur où les rôles diffèrent |
| Nom | `taskora-<APP_ENV>-<horodatage UTC>[-<étiquette>].dump` dans `BACKUP_DIR` (par défaut `backups/`) |
| Empreinte | fichier `<nom>.dump.sha256` au format de `sha256sum` |
| Copie distante | si `BACKUP_R2_BUCKET` est défini, envoi vers `r2://<bucket>/<APP_ENV>/<nom>.dump`, avec l'empreinte en métadonnée ; identifiants `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |
| Droits | dossier en `700`, sauvegarde et empreinte en `600` (sans effet sous Windows) |
| Rotation | suppression des fichiers locaux commençant par `taskora-` plus vieux que `BACKUP_KEEP_DAYS` jours (14 par défaut) ; sur R2, suppression des copies de `<APP_ENV>/` plus vieilles que `BACKUP_R2_KEEP_DAYS` jours, si cette durée est donnée |

Sans `BACKUP_R2_KEEP_DAYS`, le script ne supprime rien sur R2 : la durée de
conservation distante peut alors se régler par une règle de cycle de vie sur le
bucket. La copie qui vient d'être envoyée n'est jamais supprimée.

Avec `--from <fichier>`, le script reprend un fichier déjà produit par
`pg_dump` et n'en fait que la suite : empreinte, droits, copie distante,
rotation. Si `pg_dump` échoue, aucune
sauvegarde n'est produite et le script sort en erreur.

## Vérifier : `npm run db:restore-test`

Script : `scripts/restore-test.mjs`. Une sauvegarde qu'on n'a jamais restaurée
n'est qu'un espoir.

```
npm run db:restore-test
npm run db:restore-test -- --file backups/taskora-production-....dump
```

Sans `--file`, il prend le `.dump` le plus récent de `BACKUP_DIR`. Il :

1. compare l'empreinte au fichier `.sha256` s'il existe, et s'arrête si elle
   diffère ;
2. crée une base temporaire `taskora_restore_<horodatage>_<aléa>` sur le serveur
   de `RESTORE_SERVER_URL` (sinon celui de `DIRECT_DATABASE_URL` ou
   `DATABASE_URL`), en se connectant à la base `postgres` ;
3. restaure avec `pg_restore --exit-on-error` ;
4. compte les migrations appliquées, les comptes, les opérations du registre et
   les retraits ;
5. vérifie que chaque opération du registre est équilibrée ;
6. supprime la base temporaire, et seulement elle, même en cas d'échec.

Le compte de connexion doit pouvoir créer et supprimer une base. Le script sort
avec le code 1 en cas d'échec, ce qui permet de l'utiliser dans une tâche
planifiée qui alerte.

## Cadence recommandée

| Quand | Quoi |
|---|---|
| Chaque jour | `npm run db:backup` avec copie vers R2, en production ; les sauvegardes de l'hébergeur s'ajoutent à celle-ci, elles ne la remplacent pas |
| Chaque mois | `npm run db:restore-test` sur la dernière sauvegarde de production, contre un serveur distinct (`RESTORE_SERVER_URL`) |
| Avant chaque mise en production | une sauvegarde étiquetée |
| Avant toute opération manuelle sur la base | une sauvegarde étiquetée |

### Programmer la sauvegarde quotidienne

Sur l'hôte Docker, `infrastructure/deployment/backup.sh` lance `pg_dump` dans
le conteneur de la base, puis `scripts/backup.mjs --from` dans l'image
`migrate` sous le compte de l'hôte. Il reste à le programmer, par exemple avec
cron, sous le compte qui exploite Taskora :

```
15 2 * * * /opt/taskora/infrastructure/deployment/backup.sh >> /var/log/taskora-backup.log 2>&1
```

Sur Railway, les sauvegardes de volume demandent la formule Pro. Ce sont donc
les workers qui lancent `scripts/backup.mjs` chaque nuit à 02:15 UTC (tâche
`database.backup`, activée par `BACKUP_IN_WORKERS=true`) ; l'image porte le
client PostgreSQL 18. La copie part dans le bucket `sauvegardes`, distinct de
celui des fichiers des membres (voir `infrastructure/railway/README.md`).
L'administration montre la dernière exécution et son résultat, comme pour les
autres tâches, et un échec prévient l'équipe.

Rien ne prévient si la tâche ne tourne plus : surveiller la date du dernier
fichier (par exemple avec un service de pulsation appelé en fin de script) fait
partie de la mise en production. La liste de contrôle de
`infrastructure/deployment/production.md` exige une sauvegarde quotidienne
programmée et un test de restauration réussi avant l'ouverture.

## Sauvegarde avant déploiement

`infrastructure/deployment/deploy.sh <étiquette>` impose l'ordre : récupération
des images, sauvegarde, migrations, redémarrage. La sauvegarde est faite par
`pg_dump -Fc` dans le conteneur `postgres`, écrite dans
`$BACKUP_DIR/taskora-avant-<étiquette>-<horodatage>.dump` avec son empreinte, et
les deux fichiers passent en lecture réservée au propriétaire (`chmod 600`). Si
la sauvegarde ou une migration échoue, rien n'est redémarré.

Cette sauvegarde reste sur le serveur : elle n'est pas copiée vers R2.

## Restaurer pour de bon

À suivre dans l'ordre. Tout ce qui s'est passé après l'heure de la sauvegarde
est perdu côté base, mais pas forcément côté partenaires et opérateurs : l'étape
de rapprochement est la plus importante.

1. **Arrêter les mouvements d'argent.** Si la base répond encore, poser
   `withdrawals.paused` à vrai et activer la maintenance (`platform.maintenance`)
   dans Paramètres, avec un motif.
2. **Arrêter l'écriture.** Arrêter l'API et les processus de fond (`api` et
   `workers` dans la pile Compose). Le site peut rester en maintenance.
3. **Choisir et vérifier la sauvegarde.** Contrôler l'empreinte
   (`sha256sum -c <fichier>.sha256` depuis son dossier), puis lancer
   `npm run db:restore-test -- --file <fichier>`. Ne restaurer qu'une sauvegarde
   qui passe ce test.
4. **Conserver l'état actuel.** Si la base est lisible, la sauvegarder avec
   l'étiquette `avant-restauration`. Ne jamais restaurer par-dessus la base en
   place : on restaure à côté.
5. **Restaurer dans une base neuve.** Créer une base vide, puis
   `pg_restore --no-owner --no-privileges --exit-on-error --dbname=<url de la base neuve> <fichier>.dump`.
6. **Basculer.** Pointer `DATABASE_URL` et `DIRECT_DATABASE_URL` vers la base
   restaurée, ou échanger les noms des deux bases.
7. **Mettre le schéma à niveau.** Si le code déployé est plus récent que la
   sauvegarde, `npm run db:deploy`.
8. **Redémarrer** l'API puis les processus de fond, et vérifier la sonde de
   disponibilité de l'API (`GET /health/ready` à la racine de l'API, voir
   [../api/README.md](../api/README.md)).
9. **Rapprocher** avant de rouvrir les retraits :
   - lancer le contrôle du registre (tâche `ledger.check`, depuis Tâches
     planifiées) ;
   - relever chez chaque opérateur et chez PayPal les virements faits après
     l'heure de la sauvegarde : un retrait payé mais revenu à « approuvé » doit
     être constaté à la main avec sa référence, jamais renvoyé ;
   - demander aux partenaires de renvoyer les notifications de la période
     perdue : l'unicité des évènements empêche tout double crédit ;
   - expliquer chaque écart restant.
10. **Rouvrir** les retraits et quitter la maintenance, puis informer les
    membres touchés et rédiger un compte rendu.

## Protection des fichiers

- Chiffrer le stockage des sauvegardes et en limiter l'accès aux personnes qui
  exploitent la base. Sur le serveur, le dossier de sauvegarde ne doit être
  lisible que par le compte qui les produit ; `deploy.sh`, `backup.sh` et
  `backup.mjs` posent ces droits eux-mêmes.
- Bucket R2 de sauvegarde distinct du bucket des fichiers de l'application,
  privé, avec des identifiants qui ne servent qu'à cela.
- Ne jamais copier une sauvegarde de production sur un poste de développement
  ni dans une préproduction : elle contient des données réelles.
- Les sauvegardes conservent des données que la purge a depuis effacées de la
  base, et des comptes supprimés depuis. Leur durée de conservation doit donc
  rester courte et connue.
- `ENCRYPTION_KEYS` n'est pas dans la sauvegarde : sans le trousseau en vigueur
  au moment de la sauvegarde, les secrets chiffrés qu'elle contient sont
  illisibles. Conserver chaque trousseau retiré aussi longtemps que les
  sauvegardes qui en dépendent.

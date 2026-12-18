# Préproduction

Copie fidèle de la production, avec ses propres secrets et sa propre base.
Elle sert à répéter une mise en production avant de la faire.

## Différences avec la production

| Point | Préproduction |
|---|---|
| `APP_ENV` | `staging` |
| Secrets | Jeu distinct (`npm run secrets:generate`). Une fuite de la préproduction ne doit rien ouvrir en production. |
| Données | Jamais une copie brute de la production. Si un jeu réaliste est nécessaire, l'anonymiser d'abord. |
| Partenaires | Adaptateur `sandbox` autorisé : il produit des conversions de test signées, refusées en production. |
| Paiements | Comptes de test des prestataires (`PAYPAL_LIVE=false`, `AIRTEL_LIVE=false`). |
| Indexation | `robots.txt` interdit tout. Ajouter une authentification au proxy (`basic_auth` de Caddy) : une adresse citée ailleurs peut sinon apparaître dans un moteur. Laisser `/api/v1/webhooks` hors de cette protection pour les rappels de test. |
| R2, Turnstile | Facultatifs : la validation ne les exige qu'en production. |
| Messagerie | Obligatoire, idéalement vers une boîte de capture (Mailpit, compte de test du fournisseur). |

## Mise à jour

Le flux `.github/workflows/deploy-staging.yml` construit les images à chaque
fusion sur `main` puis appelle le crochet de déploiement de l'hébergeur
(`STAGING_DEPLOY_HOOK`). La préproduction peut recevoir automatiquement un
changement financier : c'est là qu'on le vérifie avant la production.

Après chaque mise à jour, parcourir à la main : inscription, vérification de
l'adresse, mission de test (adaptateur `sandbox`), crédit après la période de
retenue, demande de retrait, double authentification, et le même parcours dans
l'administration (validation du retrait, journal d'audit).

Le parcours automatisé `npm run test:e2e` lit le lien de vérification dans le
journal de l'API : il ne fonctionne que sans SMTP, c'est-à-dire en
développement.

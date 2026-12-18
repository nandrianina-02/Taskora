# Moyens de retrait

Étude des moyens de retrait prévus par le cahier des charges (CDC 10, 11), et
état réel de leur intégration dans le code. Les gains sont tenus en dollars
dans le registre ; un retrait est converti dans la devise du moyen au taux du
jour de la demande.

| Sujet | Code |
|---|---|
| Ouverture d'un moyen, demande, blocages | `packages/core/src/withdrawals/request.ts` |
| Validation, envoi, constat, rapprochement | `packages/core/src/withdrawals/payouts.ts` |
| Taux de change | `packages/core/src/withdrawals/rates.ts` |
| Prestataires de paiement | `packages/payment-engine/src/` |
| Moyens créés par l'amorçage | `packages/database/src/seed/reference.ts` |

## Ce qui est réellement branché

Trois prestataires existent dans le code : `manual` (virement fait à la main
puis constaté), `paypal` et `airtel`. Un quatrième, `sandbox`, n'existe que
hors production et simule une issue selon le dernier chiffre de la destination
(1 échec, 2 issue inconnue, 3 envoyé sans confirmation).

Tous les moyens créés par l'amorçage sont en mode **manuel**, **fermés**
(`enabled` à faux) et **non confirmés**. Un moyen n'est proposé à un membre que
si les trois conditions suivantes sont réunies :

- il est ouvert, et un virement réel a été constaté dans le pays
  (`operationalConfirmedAt`, CDC 31.20) : l'administration refuse d'ouvrir un
  moyen sans cette confirmation ;
- le pays du membre figure dans sa liste de pays ;
- pour les cryptomonnaies, l'interrupteur `crypto_payouts` est actif.

Passer un moyen en mode automatique exige un prestataire configuré qui prend en
charge ce moyen.

## Étude par moyen

### MVola

Les interfaces publiques connues de MVola couvrent le paiement marchand
(encaissement) et la consultation d'une transaction, pas le versement vers un
client. Source : [mvola-api-lib](https://pypi.org/project/mvola-api-lib/), qui
ne décrit que l'initiation d'un paiement marchand et deux consultations.

État : aucun prestataire automatique. Moyen `MVOLA` en mode manuel.

### Orange Money

L'API Orange Money Web Payment sert à faire payer un client sur un site ou une
application ; elle ne prévoit pas de versement vers un client. Madagascar fait
partie des pays couverts. Source :
[Orange Money Web Payment](https://developer.orange.com/apis/om-webpay).

État : aucun prestataire automatique. Moyen `ORANGE_MONEY` en mode manuel.

### Airtel Money

Payfonte annonce Airtel Madagascar (`airtel-madagascar`, MGA) en encaissement et
en décaissement. Source :
[fournisseurs pris en charge par Payfonte](https://docs.payfonte.com/en/guides/introductions/supported-providers).

État dans le code : le connecteur `airtel` n'utilise **pas** Payfonte. Il
appelle directement l'API Airtel Africa (`openapi.airtel.africa`, ou
`openapiuat.airtel.africa` tant que `AIRTEL_LIVE` est faux), chiffre le code PIN
avec la clé publique RSA remise par Airtel, et ne gère que les destinations
`PHONE_AIRTEL` en MGA. Il reste inactif tant que `AIRTEL_CONFIRMED` ne vaut pas
`true`, ce qui ne doit être fait qu'après une confirmation écrite d'Airtel et un
virement réel constaté. Il exige aussi `AIRTEL_CLIENT_ID`,
`AIRTEL_CLIENT_SECRET`, `AIRTEL_PIN` et `AIRTEL_PUBLIC_KEY`. Airtel n'envoie pas
de notification : l'issue d'un paiement est vérifiée par la tâche de
rapprochement.

### PayPal

Madagascar ne figure pas parmi les pays éligibles à PayPal Payouts. Source :
[fonctionnalités de PayPal Payouts](https://developer.paypal.com/payouts/supported-features.md).

État : le connecteur `paypal` existe (Payouts, authentification OAuth, clé
d'idempotence transmise comme `sender_batch_id` et en en-tête
`PayPal-Request-Id`). Les notifications PayPal arrivent sur
`POST /api/v1/webhooks/payments/paypal` et sont vérifiées par l'API
`verify-webhook-signature` avec `PAYPAL_WEBHOOK_ID`. Variables :
`PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_WEBHOOK_ID`, `PAYPAL_LIVE`.
Le moyen `PAYPAL` est amorcé pour 24 pays, sans Madagascar, en mode manuel.

### Cryptomonnaies

Trois moyens sont amorcés : `USDT_TRC20`, `USDC_POLYGON` et `BTC`, en mode
manuel, niveau de vérification 3, minimum 20 USD. Ils restent invisibles tant
que l'interrupteur `crypto_payouts` est coupé, ce qui est sa valeur par défaut.
Leur liste de pays est vide à l'amorçage : il faut y ajouter explicitement les
pays où le versement en cryptomonnaie est autorisé, car la réglementation
varie d'un pays à l'autre. USD, USDT et USDC sont tenus à parité ; le bitcoin a
besoin d'un taux.

## Moyens amorcés

| Code | Pays | Devise | Min | Max | Jour | Mois | Frais | Niveau |
|---|---|---|---|---|---|---|---|---|
| `MVOLA`, `ORANGE_MONEY`, `AIRTEL_MONEY` | MG | MGA | 2 | 100 | 100 | 500 | 0,10 + 1 % | 1 |
| `PAYPAL` | 24 pays, hors MG | USD | 5 | 200 | 200 | 1 000 | 2 % | 1 |
| `USDT_TRC20`, `USDC_POLYGON`, `BTC` | aucun | USDT, USDC, BTC | 20 | 500 | 500 | 2 000 | 1,50 | 3 |

Montants en dollars. Ces valeurs se modifient dans Finances > Moyens de retrait
(permission `settings.financial`).

## Côté membre

### Ajout d'un moyen

- Six ajouts au plus par jour. La destination est normalisée, chiffrée, et
  n'apparaît ensuite que masquée.
- Une destination bloquée est refusée ; une destination déjà enregistrée par
  un autre compte crée un signal `SHARED_DESTINATION`.
- Le moyen n'est utilisable qu'après `withdrawals.methodCooldownHours` heures
  (48 par défaut). Le membre reçoit une notification de sécurité. Le délai
  protège un compte volé : le titulaire légitime a le temps de réagir avant
  qu'un moyen ajouté par un tiers ne serve.

### Conditions de retrait

Avant tout montant, le compte doit remplir ces conditions :

| Code | Condition |
|---|---|
| `WITHDRAWALS_PAUSED` | retraits suspendus (`withdrawals.paused`) |
| `EMAIL_UNVERIFIED` | adresse e-mail confirmée |
| `ACCOUNT_UNDER_REVIEW`, `ACCOUNT_RESTRICTED` | compte au statut `ACTIVE` |
| `ACCOUNT_TOO_RECENT` | compte créé depuis `withdrawals.minAccountAgeDays` jours (7) |
| `SECURITY_LOCK` | pas de changement de mot de passe, de changement d'adresse e-mail ni de désactivation de la double authentification dans les `withdrawals.passwordCooldownHours` dernières heures (24) |
| `WALLET_FROZEN` | portefeuille non gelé |

Puis, pour le montant demandé : minimum et maximum du moyen, frais inférieurs
au montant, délai du moyen écoulé, niveau de vérification, nombre de retraits
du jour (`withdrawals.dailyCount`, 2), plafonds quotidien et mensuel du moyen,
vérification d'identité au-delà de `withdrawals.identityAbove` (500 USD) cumulés
sur l'année, et solde disponible suffisant.

### Double authentification

L'écran de retrait demande le code de double authentification quand elle est
active, et le formulaire d'ajout d'un moyen demande le mot de passe ou le code.
**Le serveur ne vérifie pas ces valeurs** : `addMethod` et `requestWithdrawal`
n'appellent pas la réauthentification. Tant que ce n'est pas corrigé, il ne faut
pas présenter cette vérification comme une garantie.

## Cycle d'un retrait

| Statut | Sens |
|---|---|
| `REQUESTED` | demande enregistrée, montant réservé |
| `IN_REVIEW` | vérification humaine requise (risque, destination partagée, alertes ouvertes) |
| `APPROVED` | approuvé, en attente d'envoi |
| `PROCESSING` | une tentative de paiement est ouverte |
| `PAID` | payé ; le moyen est marqué vérifié |
| `FAILED` | échec définitif, montant restitué |
| `REJECTED` | refusé par l'équipe, montant restitué, motif visible du membre |
| `CANCELLED` | annulé par le membre, possible seulement en `REQUESTED` ou `IN_REVIEW` |

À la demande, le montant passe du solde disponible au solde réservé. Une
demande n'est approuvée d'office que si rien ne justifie une vérification, que
le moyen est automatique et que le montant est inférieur à
`withdrawals.autoApproveBelow` (0 par défaut, donc jamais).

Après approbation humaine d'un moyen automatique, l'envoi part seul sous
`withdrawals.dualApprovalAbove` (200 USD) ; au-delà, une autre personne que
celle qui a approuvé doit déclencher ou constater le paiement. Personne ne
traite son propre retrait.

## Jamais payé deux fois

- **Double clic.** La demande porte une `clientKey` produite par le navigateur ;
  la même clé renvoie le retrait déjà créé.
- **Tentative enregistrée avant l'appel.** Chaque tentative est écrite en base
  avec la clé d'idempotence `TSK-<référence>-<numéro>` avant tout appel au
  prestataire, et le retrait passe en `PROCESSING`. En cas d'arrêt brutal, on
  sait qu'un envoi a pu partir.
- **Un seul paiement actif.** Un index unique interdit deux tentatives
  `CREATED`, `SENT`, `UNKNOWN` ou `SUCCEEDED` pour un même retrait.
- **Issue inconnue.** Une réponse ambiguë, une erreur réseau pendant l'envoi ou
  un conflit chez le prestataire donnent `UNKNOWN`. Aucune nouvelle tentative
  n'est faite : l'équipe est prévenue, et la tâche `payouts.reconcile` (toutes
  les 10 minutes) interroge le prestataire. Une tentative `CREATED` depuis plus
  de 10 minutes devient `UNKNOWN`. Une alerte part au-delà de 48 heures.
- **Reprises bornées.** Seuls les échecs d'authentification, de limite de débit
  (429) ou de réseau sont retentés, jusqu'à `withdrawals.maxAttempts` (3), avec
  une attente de 5 minutes multipliée par le numéro de tentative. Tout autre
  échec restitue le montant.
- **Contradiction.** Un prestataire qui annonce un échec après une réussite
  déclenche une alerte, sans écriture automatique.
- **Notifications des prestataires.** Elles sont dédoublonnées par
  `payment:<prestataire>:<évènement>`.

## Paiement manuel tracé

Pour un moyen manuel, ou pour constater l'issue d'un paiement `UNKNOWN` :

1. « Afficher la destination » : la consultation est inscrite au journal
   d'audit au nom de la personne (permission `withdrawals.pay`).
2. Effectuer le virement chez l'opérateur, ou vérifier son issue.
3. « Constater le paiement » : résultat, référence du virement (obligatoire
   pour une réussite, unique sur toute la plateforme), coût payé par Taskora,
   note, justificatif facultatif.

Une réussite inscrit le paiement au registre (réservé vers trésorerie et frais
de retrait), le coût éventuel, et passe le retrait en `PAID`. Un échec restitue
le montant au membre.

## Taux de change

Un retrait garde le taux appliqué le jour de sa demande. Les taux sont relevés
toutes les 6 heures depuis `FX_URL` ; une variation de plus de 20 % est refusée
et signalée. Un taux de plus de 72 heures (7 jours pour un taux saisi à la main)
bloque les retraits concernés (`RATE_STALE`, 503). Un taux saisi à la main est
inscrit au journal d'audit.

## Ce qui dépend de l'exploitant

| Décision ou action | Où | Bloque |
|---|---|---|
| Ouvrir un compte professionnel chez chaque opérateur mobile | hors code | tout versement mobile, même manuel |
| Constater un premier virement réel par pays et par moyen | Finances > Moyens de retrait | l'affichage du moyen aux membres |
| Obtenir la confirmation écrite d'Airtel, puis poser `AIRTEL_CONFIRMED=true` | variables d'environnement | le mode automatique Airtel |
| Choisir entre l'API Airtel directe et un agrégateur comme Payfonte | développement | un éventuel connecteur Payfonte, inexistant |
| Créer l'application PayPal et le webhook, renseigner `PAYPAL_*` | variables d'environnement | le mode automatique PayPal |
| Valider juridiquement le versement en cryptomonnaie par pays, renseigner les pays, activer `crypto_payouts` | Paramètres > Fonctionnalités, Finances > Moyens de retrait | les trois moyens crypto |
| Fixer les seuils `withdrawals.*` et `adjustments.soloLimit` | Paramètres | le niveau de contrôle humain |
| Renseigner `FX_URL` ou saisir les taux à la main | variables, Finances > Taux de change | toute conversion en MGA ou BTC |
| Alimenter la trésorerie des comptes opérateurs | hors code | les paiements eux-mêmes |

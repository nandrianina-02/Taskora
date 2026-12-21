# Partenaires d'offres

Ce document décrit comment Taskora reçoit les notifications de conversion
(« postbacks ») de ses partenaires, comment il calcule et retient les gains, et
la procédure à suivre avant d'activer un partenaire. Il s'adresse à l'équipe
technique et aux personnes qui configurent les partenaires dans
l'administration.

| Sujet | Code |
|---|---|
| Connecteurs (signature, lecture, réponse) | `packages/partner-engine/src/adapters/` |
| Réception et traitement des notifications | `packages/core/src/conversions/process.ts` |
| Répartition et délais de validation | `packages/core/src/rewards/rules.ts`, `packages/core/src/rewards/rewards.ts` |
| Clés, conformité, statut, test | `packages/core/src/partners/manage.ts`, `packages/core/src/partners/credentials.ts` |
| Partenaires créés par l'amorçage | `packages/database/src/seed/reference.ts` |

## Parcours d'une notification

1. Le partenaire appelle `GET` ou `POST /api/v1/webhooks/<identifiant>`, où
   l'identifiant est le champ « Identifiant » (slug) du partenaire. Toute autre
   méthode reçoit 405. La fiche partenaire affiche l'« Adresse de notification »
   (`${API_URL}/api/v1/webhooks/<identifiant>`) et l'« Adresse de retour »,
   c'est-à-dire la même adresse suivie des paramètres que le partenaire doit
   remplir.
2. Un identifiant inconnu, le partenaire interne `taskora`, ou un partenaire au
   statut `DRAFT` ou `DISABLED` reçoivent 404. Les statuts `TESTING`, `ACTIVE`
   et `PAUSED` sont acceptés.
3. Si la liste « Adresses IP autorisées » n'est pas vide, l'adresse de l'appelant
   doit y figurer, seule ou dans une plage CIDR (`203.0.113.0/24`,
   `2001:db8::/32`). La vérification (`packages/core/src/partners/addresses.ts`)
   ramène la forme IPv6 d'une adresse IPv4 (`::ffff:203.0.113.9`) à sa forme
   IPv4. Chaque entrée est validée à l'enregistrement. Derrière un proxy,
   `TRUST_PROXY` doit être réglé, sinon l'adresse vue est celle du proxy.
4. La signature est vérifiée sur l'URL reconstituée à partir de `API_URL` et de
   la chaîne de paramètres reçue telle quelle. Pour les partenaires qui signent
   l'URL entière (BitLabs, AdGem, modes `url-hmac` du connecteur configurable),
   l'adresse déclarée chez le partenaire doit donc être exactement l'adresse de
   notification affichée, sur le domaine de `API_URL`.
5. La notification est enregistrée avec une clé d'unicité
   `partner:<id>:<identifiant d'évènement>`. Une notification déjà reçue n'est
   pas retraitée : le compteur de doublons augmente et le partenaire reçoit la
   même réponse qu'une acceptation. C'est ce qui rend les reprises du partenaire
   sans danger.
6. La réponse part tout de suite ; le traitement se fait ensuite dans la file
   `conversions`. En cas d'échec, il est retenté jusqu'à 8 fois, avec une attente
   de `min(2^tentative, 360)` minutes. La tâche `conversions.sweep` (toutes les
   5 minutes) reprend les notifications restées en attente plus de 2 minutes et
   celles dont la reprise est due. Aucun portefeuille n'est touché pendant la
   requête du partenaire (CDC 7.5).
7. Une signature refusée donne le statut `REJECTED`, un évènement de sécurité
   `WEBHOOK_REJECTED`, et la réponse d'erreur du connecteur. Une notification
   illisible donne `FAILED` et une réponse 500, pour que le partenaire réessaie.

L'écran « Notifications reçues » de l'administration liste ces évènements. Le
rejeu manuel exige la permission `system.manage` et reste refusé pour une
notification non signée ou déjà traitée.

### Réponses renvoyées au partenaire

| Cas | Par défaut | BitLabs | AdGem |
|---|---|---|---|
| Acceptée ou doublon | 200, corps `1` | 200, corps `OK` | 200, corps `OK` |
| Signature ou adresse refusée | 403, `invalid signature` | 403 | 422 |
| Erreur de lecture | 500, `error` | 500 | 500 |

Le connecteur configurable renvoie le texte du réglage « Réponse attendue par
le partenaire » (`ackBody`) pour une notification acceptée ou un doublon, et
`1` si ce réglage est vide.

### Champs non signés

Plusieurs partenaires signent une partie seulement de la notification. Une
notification valide, une fois connue, permettrait alors d'en fabriquer
d'autres en changeant la transaction ou le montant. Pour ces partenaires, la
liste des adresses d'envoi est **obligatoire** : l'activation est refusée
sans elle (`SENDERS_REQUIRED`), et elle ne peut plus être vidée tant que le
partenaire est actif.

| Partenaire | Champs hors signature |
|---|---|
| Torox | transaction, montant |
| Lootably | transaction |
| CPX Research | montant |
| Connecteur configurable | ceux que le texte signé n'inclut pas (aucun en mode `url-hmac`) |

La fiche du partenaire signale l'exigence dans « Avant l'activation ».

## Attribution et contrôles

Chaque démarrage de mission crée un clic avec un identifiant unique, et le
membre est connu du partenaire sous un pseudonyme propre à ce partenaire, jamais
sous son identifiant Taskora (CDC 6.4). À la réception :

- clic présent mais rattaché à un autre membre : signal `CLICK_MISMATCH` ;
- clic absent : Taskora cherche un clic du même membre sur la même offre dans
  les `offers.clickValidityDays` jours (45 par défaut) ; sinon, signal
  `NO_CLICK` ;
- clic trop ancien : signal `EXPIRED_CLICK`.

Les signaux `CLICK_MISMATCH`, `NO_CLICK`, `TOO_FAST`, `COUNTRY_MISMATCH`,
`REPEATED`, `DAILY_VOLUME`, `HIGH_VALUE` (gain brut supérieur à
`rewards.maxSingle`) et `RISKY_USER` retiennent la récompense jusqu'à une
décision humaine (CDC 12.4) : elle passe « en examen ». Un VPN seul n'en fait
pas partie.

Une notification au résultat `PENDING` (connecteur bac à sable) marque la
conversion « en attente du partenaire » ; une notification ultérieure
`APPROVED` ou `REJECTED` la fait avancer.

## Répartition 65 / 25 / 10 (CDC 8)

Le revenu brut annoncé par le partenaire est partagé entre le membre, la
commission de Taskora et une réserve.

| Part | Réglage | Valeur par défaut |
|---|---|---|
| Membre | `rewards.userBps` | 6500 (65 %) |
| Réserve | `rewards.reserveBps` | 1000 (10 %) |
| Commission | reste du brut | 25 % |

- **Où.** Le calcul est fait par `splitReward` (`packages/core/src/rewards/rules.ts`)
  au moment où la récompense est créée (`createReward`,
  `packages/core/src/rewards/rewards.ts`). La commission est toujours le reste,
  ce qui garantit `membre + commission + réserve = brut`. Une contrainte SQL le
  vérifie aussi sur la table `rewards` (migration `garde_fous`).
- **Réglable.** Oui, de deux façons :
  - les réglages généraux `rewards.userBps` et `rewards.reserveBps`, dans
    Paramètres (permission `settings.financial`, motif obligatoire, historisé).
    La somme membre + réserve ne peut pas dépasser 100 % ;
  - des règles par partenaire, par catégorie ou par offre, dans Finances >
    Règles de répartition. La plus précise l'emporte (offre, puis partenaire,
    puis catégorie). Une règle peut aussi fixer un montant membre fixe, un
    minimum ou un maximum. Changer une règle recalcule le montant affiché des
    offres.
- **Affichage.** Le montant montré au membre est déjà sa part : « La récompense
  affichée est celle que vous recevrez ».
- **Exceptions.** Les micro-tâches internes sont payées par Taskora (compte
  `TASK_EXPENSE`) ; un bonus de campagne vient du compte `PROMOTION_EXPENSE`.

À la création, l'écriture `REWARD_HOLD` débite `PARTNER_UNCONFIRMED` et crédite
le solde en attente du membre, la commission non confirmée et la réserve non
confirmée. À l'échéance, `REWARD_RELEASE` rend le gain disponible et transforme
la créance non confirmée en créance sur le partenaire (`PARTNER_RECEIVABLE`).

## Délai de validation (`holdDays`)

Un gain reste « en attente » pendant le délai du partenaire (`holdDays`, champ
« Délai de validation (j) »). Le délai sert à absorber les annulations tardives
des partenaires avant que le membre ne puisse retirer.

La tâche `rewards.release` (toutes les 10 minutes) ne libère que les gains « en
attente » arrivés à échéance, et pas :

- ceux qui attendent encore la décision du partenaire ;
- ceux des comptes dont le statut n'est ni `ACTIVE`, ni `LIMITED`, ni `PENDING` ;
- ceux des comptes au risque `CRITICAL`, qui passent en examen.

Un gain « en examen » n'est jamais libéré automatiquement : il attend une
décision dans l'écran Conversions. Sa date de mise à disposition est reculée de
`rewards.reviewHoldDays` jours (14 par défaut), mais une validation humaine le
libère aussitôt, même avant la fin du délai du partenaire. De même, une
micro-tâche acceptée par l'équipe est payée sans délai.

## Annulations (chargebacks)

- Une annulation (`REVERSED`) reprend tout ce qui reste de la récompense.
- Un ajustement (`ADJUSTED`) négatif fait une reprise partielle,
  proportionnelle sur chaque part ; nul, il est ignoré ; positif, il crée une
  conversion de bonus.
- Si l'annulation arrive avant la conversion qu'elle vise, le traitement échoue
  avec `CONVERSION_MISSING` et sera retenté.
- Si le gain avait déjà été retiré, le solde disponible du membre peut devenir
  négatif : c'est une dette visible, autorisée par la base uniquement pour les
  écritures `REWARD_REVERSAL` et `ADJUSTMENT`. Le membre reçoit la notification
  `REWARD_REVERSED`.

## Rapprochement

- **Côté partenaire.** BitLabs envoie des notifications de type
  `RECONCILIATION` qui portent la référence de la transaction d'origine ; elles
  sont traitées comme des ajustements.
- **Côté trésorerie.** Chaque paiement reçu d'un partenaire s'enregistre dans
  Finances > Versements partenaires (permission `finance.manage`) : période,
  montant attendu, montant reçu, référence (unique par partenaire). L'écart est
  passé au compte `SETTLEMENT_VARIANCE`. La fiche partenaire montre le revenu
  brut, la commission, ce qui est à recevoir et ce qui n'est pas encore
  confirmé.
- **Contrôle global.** La tâche `ledger.check` (chaque nuit) vérifie l'équilibre
  du registre et suspend les retraits en cas d'anomalie.

## Fiches par partenaire

Les cinq partenaires externes sont créés par l'amorçage au statut `DRAFT`.
L'amorçage ne modifie jamais un partenaire existant.

### BitLabs

| | |
|---|---|
| Identifiant amorcé | `bitlabs`, connecteur `bitlabs`, délai 7 jours |
| Adresse | `/api/v1/webhooks/bitlabs` |
| Clés | Jeton de l'application (`appToken`), secret de l'application (`appSecret`) |
| Réglages | aucun |
| Paramètres de retour | `uid`, `tx`, `usd`, `activity`, `type`, `ref`, `click_id` ; BitLabs ajoute `hash` |
| Signature | HMAC-SHA1 de l'URL complète sans `hash`, clé `appSecret` |
| Unicité | `tx` |
| Annulation | `activity=RECONCILIATION` : ajustement de la transaction `ref` |
| Offres | sondages personnels lus à l'affichage, et mur d'offres ; pas de catalogue |

Sources :
[sécurisation des callbacks](https://developer.bitlabs.ai/docs/securing-callbacks-through-hashing)
(HMAC SHA1 en hexadécimal de l'URL entière avec le secret de l'application,
sans encoder ni décoder l'URL) ;
[callbacks](https://developer.bitlabs.ai/docs/callbacks) (adresses d'envoi
20.76.54.40/29, 18.199.243.90, 18.157.62.114, 18.193.24.206 ; reprise tant
qu'un 200 n'est pas reçu). La plage se saisit telle quelle : `20.76.54.40/29`.

Tant que BitLabs n'a pas validé le compte éditeur, son API répond 403
« publisher not verified » : le test de connexion l'affiche comme tel, le jeton
n'est pas en cause. Les réglages de monnaie de l'application BitLabs : multiplicateur
1, part du membre 65 %, décimales visibles, « Overriding Rewards » sur « Yes » (Taskora
calcule lui-même le gain à partir du revenu en dollars).

### CPX Research

| | |
|---|---|
| Identifiant amorcé | `cpx-research`, connecteur `cpx`, délai 30 jours |
| Adresse | `/api/v1/webhooks/cpx-research` |
| Clés | Identifiant de l'application (`appId`), clé de hachage (`secureHash`) |
| Réglages | Adresse de l'API des sondages (`apiUrl`) |
| Paramètres de retour | `status`, `trans_id`, `user_id`, `sub_id`, `amount_usd`, `offer_id`, `type`, `ip_click`, `hash` |
| Signature | MD5 de `<trans_id>-<secureHash>`, comparé à `hash` ou `secure_hash` |
| Unicité | `<trans_id>:<status>` |
| Annulation | `status=2` : annulation complète |

La documentation de CPX Research n'est accessible qu'aux éditeurs inscrits
(espace éditeur `publisher.cpx-research.com`) : le schéma de signature est à
confirmer avec le contrat avant activation. Elle ne couvre pas le montant :
les adresses d'envoi de CPX sont exigées avant l'activation.

### AdGem

| | |
|---|---|
| Identifiant amorcé | `adgem`, connecteur `adgem`, délai 14 jours |
| Adresse | `/api/v1/webhooks/adgem` |
| Clés | Identifiant de l'application (`appId`), clé des notifications (`postbackKey`), jeton de l'API des offres (`apiToken`, facultatif) |
| Réglages | adresse du catalogue, lien du mur d'offres |
| Signature | HMAC-SHA256 de l'URL complète sans `verifier`, clé `postbackKey` ; AdGem ajoute `verifier` lui-même |
| Unicité | `request_id`, sinon `<transaction>:<r ou c>:<objectif>` |
| Annulation | montant négatif : annulation complète de la conversion visée |

Source : [configuration du postback web](https://docs.adgem.com/publisher-support/web-postback-setup).

### Torox

| | |
|---|---|
| Identifiant amorcé | `torox`, connecteur `torox`, délai 14 jours |
| Adresse | `/api/v1/webhooks/torox` |
| Clés | Identifiant éditeur (`publisherId`), identifiant de l'application (`appId`), clé secrète (`secretKey`) |
| Réglages | adresse du catalogue, lien du mur d'offres |
| Paramètres de retour | `id`, `oid`, `oname`, `event`, `payout`, `amount`, `user_id`, `subid1`, `ip`, `sig` |
| Signature | MD5 de `<oid>-<user_id>-<secretKey>`, comparé à `sig` |
| Unicité | `<id>:<r ou c>` |
| Annulation | `payout` négatif ou `status=chargeback` |

Torox ne publie pas sa documentation : elle est réservée aux éditeurs inscrits.
Telle qu'elle est codée, la signature ne couvre ni `id` ni `payout` : les
adresses d'envoi de Torox sont exigées avant l'activation (voir « Champs non
signés »). Sans catalogue configuré, le test de connexion n'interroge rien et
laisse l'état « Non vérifiée » ; la preuve attendue est une notification de
test signée.

### Lootably

| | |
|---|---|
| Identifiant amorcé | `lootably`, connecteur `lootably`, délai 14 jours |
| Adresse | `/api/v1/webhooks/lootably` |
| Clés | Identifiant de l'emplacement (`placementId`), clé d'API (`apiKey`), secret des notifications (`postbackSecret`) |
| Réglages | lien du mur d'offres |
| Paramètres de retour | `userID`, `transactionID`, `ip`, `offerID`, `offerName`, `goalID`, `goalName`, `revenue`, `currencyReward`, `status`, `sid2`, `hash` |
| Signature | SHA-256 de `userID + ip + revenue + currencyReward + postbackSecret`, sans séparateur |
| Unicité | `<transactionID>:<0 ou 1>` |
| Annulation | `status=0` : annulation complète |

Source : [postbacks Lootably](https://documentation.lootably.com/docs/postbacks).
Lootably y indique qu'un statut `0` signifie un chargeback mais que seuls des
statuts `1` sont envoyés aujourd'hui, et attend le corps de réponse `1`, ce que
renvoie le connecteur. La signature ne couvre pas `transactionID` : les
adresses d'envoi de Lootably sont exigées avant l'activation.

### Connecteur configurable

Il permet d'ajouter depuis l'administration un réseau dont le postback suit un
schéma courant, sans développement (CDC 32).

| Champ | Rôle |
|---|---|
| Clé secrète de signature (`secret`) | obligatoire |
| Lien du mur d'offres, titre affiché | obligatoires ; `{USER_ID}` et `{CLICK_ID}` sont remplacés |
| Description affichée | facultative |
| Réponse attendue (`ackBody`) | renvoyée au partenaire ; `1` par défaut |
| Catégorie | `SURVEY`, `APP_GAME`, `SPONSORED`, `VISIT` ou `VIDEO` |
| Mode de signature | `md5`, `sha1`, `sha256`, `hmac-sha1`, `hmac-sha256`, `url-hmac-sha1`, `url-hmac-sha256` |
| Nom du paramètre de signature | obligatoire |
| Texte signé | par exemple `{user_id}{tx}{payout}{secret}` ; doit contenir `{secret}` hors modes HMAC, sinon la signature est refusée |
| Paramètres transaction, utilisateur, revenu | obligatoires |
| Paramètres clic, offre, titre, statut | facultatifs |
| Valeurs d'annulation | liste séparée par des virgules ; un revenu négatif annule aussi |

L'adresse de retour affichée sur la fiche se construit à partir des noms de
paramètres saisis (`?tx={tx}&uid={uid}…`) ; il reste à remplacer chaque
`{…}` par la macro correspondante du partenaire.

Son test de connexion vérifie seulement que les champs obligatoires sont
remplis : il ne contacte pas le partenaire et laisse donc l'état « Non
vérifiée ». L'activation demande alors une notification signée reçue avec les
clés en vigueur.

### Bac à sable

Le connecteur `sandbox` n'existe que si `APP_ENV` n'est pas `production`. Il
signe l'URL sans `sig` en HMAC-SHA256 et accepte les statuts `approved`,
`pending`, `rejected`, `reversed` et `adjusted`. Il sert aux tests de bout en
bout et à la démonstration ; il ne doit jamais être configuré en production.

## Activation d'un partenaire

Aucun partenaire n'est actif sans contrat, sans clés et sans test de bout en
bout. L'ordre à suivre :

1. **Contrat.** Le contrat d'éditeur est signé et autorise la redistribution en
   argent. Les douze points de « Conformité (CDC 25) » se confirment au fur et à
   mesure, chacun au nom de la personne qui le confirme, avec une note ou la
   référence du contrat.
2. **Clés.** Saisir les « Clés d'accès » (permission `partners.secrets`). Elles
   sont chiffrées, ne sont plus jamais réaffichées, et seule une indication des
   quatre derniers caractères reste visible. Enregistrer des clés remet la
   connexion à « Non vérifiée ».
3. **Côté partenaire.** Déclarer l'adresse de retour affichée sur la fiche, à
   l'identique. Renseigner les adresses IP autorisées (adresses ou plages
   CIDR) ; elles sont obligatoires pour les partenaires listés dans « Champs
   non signés ».
4. **Statut `TESTING`.** Les missions du partenaire ne sont visibles que de
   l'équipe, et ses notifications sont acceptées. « Tester la connexion » doit
   répondre « Opérationnelle ». Ce test interroge l'API du partenaire avec les
   clés ; il ne prouve pas que la signature des notifications est correcte.
   Quand rien ne peut être interrogé (connecteur configurable, Torox ou AdGem
   sans catalogue), l'état reste « Non vérifiée » et une notification de test
   signée, reçue depuis le dernier enregistrement des clés, en tient lieu.
5. **Test de bout en bout.** Depuis un compte de l'équipe, démarrer une mission
   du partenaire, la terminer ou faire envoyer une notification de test, puis
   vérifier : la notification est « traitée » dans Notifications reçues, la
   conversion apparaît dans Conversions, le gain apparaît en attente dans le
   portefeuille du compte. Confirmer alors le point « Signature testée ».
6. **Activation.** Passer au statut `ACTIVE` avec un motif. L'activation est
   refusée si une clé obligatoire manque (`PARTNER_INCOMPLETE`), si la
   connexion n'est ni « OK » ni prouvée par une notification signée
   (`PARTNER_UNTESTED`), ou si les adresses d'envoi exigées manquent
   (`SENDERS_REQUIRED`). La liste de conformité
   complète n'est exigée qu'en production (`PARTNER_COMPLIANCE`) : en
   préproduction, il faut la tenir sans que le code l'impose.

Chaque changement de statut est inscrit au journal d'audit. La tâche
`partners.check` contrôle la connexion toutes les deux heures et prévient
l'équipe quand un partenaire jusque-là opérationnel tombe.

# Guide de l'administration

Pour l'équipe : administrateurs, finance, support. L'administration est à
l'adresse `/admin` du site. Les noms en gras sont ceux de l'écran ; entre
parenthèses, la permission qu'exige l'action.

## Accès

- L'administration est réservée aux comptes qui ont au moins un rôle autre que
  `USER`. Un membre sans rôle voit « Espace réservé à l'équipe ».
- En préproduction et en production, chaque action exige une session ouverte
  avec la double authentification. Sans elle, l'écran « Double authentification
  requise » renvoie vers Sécurité du compte. Un compte de l'équipe ne peut pas
  désactiver sa double authentification.
- Une session de l'équipe dure 12 heures.
- Chaque requête sur l'administration est enregistrée (**Accès à
  l'administration**), et chaque modification sensible figure au **Journal
  d'audit** avec son auteur et son motif.
- La navigation ne montre que ce que vos permissions ouvrent ; l'API refuse de
  toute façon le reste.

Le premier administrateur se crée en ligne de commande (`npm run admin:create`).
Ensuite, un compte de l'équipe est un compte membre auquel on attribue un rôle
depuis sa fiche.

## Rôles

| Rôle | Peut | Ne peut pas |
|---|---|---|
| Modérateur / Support | lire les membres, missions, conversions, contestations et retraits ; examiner les soumissions de micro-tâches ; répondre aux demandes d'assistance et aux messages de contact | modifier un solde, approuver ou payer un retrait, trancher une contestation, décider d'une conversion |
| Finance | examiner et payer les retraits, gérer la trésorerie, les versements des partenaires et les taux, proposer un ajustement, lire les alertes et les rapports | approuver un ajustement, modifier les paramètres financiers, gérer les rôles |
| Administrateur | tout | — |

Le rôle « Modérateur / Support » (code `SUPPORT`) correspond au CDC 2.4 : il
examine les justificatifs et peut escalader une demande vers un administrateur.
**Rôles et permissions** permet d'en composer d'autres (code en majuscules, par
exemple `MODERATION`) à partir des permissions existantes ; les permissions
sensibles y sont signalées. Les rôles Administrateur et Membre ne se modifient
pas. Personne ne peut accorder une permission qu'il n'a pas, le dernier
administrateur ne peut pas être retiré, et changer les rôles de quelqu'un ferme
ses sessions.

Principe (CDC 2) : un agent du support ne modifie jamais un solde et ne valide
jamais un paiement. Exception à connaître : accepter une soumission de
micro-tâche (`submissions.review`, que le rôle Support possède) crédite le
membre aussitôt, sauf si l'antifraude a mis le gain en vérification : il
attend alors la décision d'une personne qui a `conversions.manage`. Si toute
acceptation doit rester à la finance, retirer `submissions.review` du rôle
Support.

Règles que le système impose à tous, administrateurs compris :

- personne ne traite son propre retrait, n'ajuste son propre solde, n'examine sa
  propre soumission ni ne tranche sa propre contestation ;
- au-delà du seuil de double validation, celui qui a approuvé un retrait ne peut
  pas le payer ;
- au-delà du plafond d'ajustement en solo, celui qui propose un ajustement ne
  peut pas l'approuver ;
- un solde ne se modifie jamais directement : toute correction est une écriture.

## Retraits

**Retraits** liste les demandes, filtrables par statut, paiement et moyen
(`withdrawals.read`).

### Vérifier avant d'approuver

Sur la fiche d'un retrait, contrôler :

- **Motifs de vérification** : pourquoi la demande est en vérification (risque
  du compte, destination partagée avec un autre compte, alertes ouvertes) ;
- **Bénéficiaire** : statut du compte, pays, ancienneté ;
- **Titulaire** et moyen : date d'ajout, date à laquelle il est devenu
  utilisable, s'il a déjà servi à un paiement réussi (**Moyen vérifié le**) ;
- **Origine des fonds** : gains confirmés par partenaire ;
- **Retraits précédents** et **Alertes**.

Un signal isolé, comme un VPN, ne prouve pas une fraude (CDC 12).

### Décider (`withdrawals.review`)

- **Approuver** : un moyen automatique part aussitôt, sauf au-delà du seuil de
  double validation (`withdrawals.dualApprovalAbove`, 200 USD par défaut), où une
  autre personne doit déclencher l'envoi.
- **Rejeter** : motif obligatoire, communiqué au membre ; le montant revient sur
  son solde.

### Payer (`withdrawals.pay`)

- **Moyen automatique** : **Envoyer au prestataire**. Le paiement n'est jamais
  envoyé deux fois : une issue incertaine se vérifie, elle ne se renvoie pas.
- **Moyen manuel** :
  1. **Afficher la destination** : la consultation est enregistrée au journal
     d'audit à votre nom ;
  2. faire le virement chez l'opérateur ;
  3. **Constater le paiement** : **Virement effectué** avec la **Référence du
     virement** (obligatoire, et rattachable à un seul retrait), le coût payé par
     Taskora, une note et, si possible, un justificatif ; ou **Virement non
     effectué**, ce qui restitue le montant au membre.
- **Issue du paiement inconnue** : ne pas relancer l'envoi. Vérifier chez le
  prestataire, puis **Constater l'issue** avec sa référence en cas de réussite,
  ou constater l'échec (CDC 10.6).

### À ne jamais faire

- Renvoyer un paiement dont l'issue est inconnue.
- Payer un retrait hors de la plateforme sans le constater avec sa référence.
- Copier une destination ailleurs que pour effectuer le paiement.
- Corriger un solde autrement que par un ajustement.
- Rouvrir les retraits après une suspension automatique du contrôle du registre
  sans avoir expliqué chaque écart.

## Conversions

**Conversions** (`conversions.read`) liste les actions annoncées par les
partenaires et les récompenses calculées. Celles « en vérification » attendent
une décision humaine : clic absent ou incohérent, mission trop rapide, pays
différent, volume inhabituel, montant élevé, compte à risque.

**Décider** (`conversions.manage`), motif obligatoire, inscrit dans l'historique
de la conversion :

| Décision | Quand | Effet |
|---|---|---|
| **Valider** | conversion en attente, déjà confirmée par le partenaire | les alertes liées sont écartées ; le gain devient disponible dès la fin du délai de validation du partenaire, tout de suite s'il est déjà écoulé |
| **Refuser** | conversion en attente | le gain est annulé ; le membre est prévenu et peut contester |
| **Annuler après coup** | conversion confirmée | reprend le gain déjà accordé, quitte à rendre le solde négatif |
| **Mettre en attente** | gain encore en attente | le gain passe en vérification et ne sera pas libéré automatiquement |

Un gain en vérification ne se libère jamais seul. Le valider lève le doute sans
raccourcir le délai du partenaire : tant que celui-ci court, le partenaire peut
encore annuler, et le revenu n'est pas acquis (CDC 32). Chaque décision figure
dans l'historique de la conversion et au journal d'audit ; une décision refusée
par un contrôle n'y laisse pas de trace.

**Notifications reçues** (`partners.read`) montre chaque appel entrant d'un
partenaire ou prestataire : signature, tentatives, erreurs. **Rejouer**
(`system.manage`) relance le traitement d'une notification signée et pas encore
traitée ; le rejeu ne crédite jamais deux fois.

## Micro-tâches et soumissions

**Micro-tâches** (`tasks.manage` pour créer et modifier) :

- une micro-tâche est une mission interne, enregistrée en brouillon sauf si l'on
  coche la publication ; publier prévient les membres concernés ;
- titres et descriptions se saisissent en français et en anglais ; le
  formulaire se compose champ par champ (identifiant en minuscules) ;
- la validation est soit humaine, avec un délai de réponse affiché au membre,
  soit automatique : une soumission conforme aux réponses attendues est
  acceptée sans examen ;
- une fois des soumissions reçues, le formulaire ne se modifie plus et la
  récompense ne peut plus baisser.

**Soumissions** (`submissions.review`), les plus anciennes d'abord :

- **Accepter** : la conversion est créée et le gain est crédité au membre
  immédiatement, sans délai de validation, puisqu'une personne a vérifié le
  travail. Un gain mis en vérification par l'antifraude reste bloqué, sauf si
  la personne qui accepte peut trancher les conversions (`conversions.manage`) ;
- **Refuser** : motif communiqué au membre, qui peut contester.

La tâche `tasks.overdue` signale chaque heure les soumissions en retard.

## Partenaires

**Partenaires** (`partners.read`, `partners.manage`, `partners.secrets` pour les
clés). La procédure complète d'activation, les connecteurs et leurs signatures
sont décrits dans
[../integrations/partners.md](../integrations/partners.md). En résumé : créer en
brouillon, saisir les clés, déclarer l'adresse de retour chez le partenaire,
renseigner ses adresses d'envoi (adresses ou plages CIDR, obligatoires pour
Torox, Lootably, CPX Research et un connecteur configurable dont la signature
est partielle), passer en test, **Tester la connexion**, faire un essai de bout
en bout, compléter la **Conformité (CDC 25)**, puis activer avec un motif.
Quand le test ne peut rien interroger chez le partenaire, la connexion reste
« Non vérifiée » et une notification de test signée en tient lieu.

**Synchroniser** relance l'import des missions du partenaire ; la fiche montre
les dernières synchronisations, les notifications en erreur et les versements
reçus.

## Antifraude et blocages

**Alertes antifraude** (`fraud.read` ; décision `fraud.manage`) : chaque signal
avec ses données brutes au moment où il a été relevé. Un signal n'est pas une
preuve.

| Décision | Usage |
|---|---|
| Passer en examen (`REVIEWING`) | l'alerte est prise en charge |
| Confirmer (`CONFIRMED`) | la fraude est établie ; résolution écrite obligatoire |
| Écarter (`DISMISSED`) | fausse alerte ; résolution écrite obligatoire |

La décision et son motif sont journalisés, et le niveau de risque du membre est
recalculé.

Le système ne suspend ni ne bannit jamais seul : au niveau de risque critique,
il limite le compte et demande une vérification. Toute mesure plus forte est une
décision humaine, motivée, que le membre peut contester depuis Contestations
(CDC 12).

**Blocages** (`fraud.manage`) : refuser à l'inscription, à la connexion ou au
retrait une adresse IP, un domaine e-mail, une adresse e-mail, un appareil, une
destination de retrait ou un pays. Un blocage a un motif, éventuellement une
date d'expiration, s'applique tout de suite et figure au journal. **Lever** le
supprime.

## Membres

**Membres** (`users.read`) puis la **Fiche membre** :

- **Changer le statut** (`users.manage`) :

| Statut | Effet |
|---|---|
| Actif | accès normal |
| Limité | missions réduites aux sondages et micro-tâches ; retraits impossibles |
| Suspendu | **Fin de la suspension** obligatoire ; portefeuille gelé |
| Banni | connexion impossible, sessions fermées ; portefeuille gelé |

  Le motif est conservé et communiqué au membre. Le portefeuille est gelé,
  jamais vidé. Agir sur un membre de l'équipe exige `roles.manage`.
  Quand une suspension arrive à son terme, le compte redevient actif à la
  connexion suivante et le portefeuille gelé par cette suspension est dégelé ;
  un gel posé pour une autre raison reste en place. L'opération est inscrite au
  journal d'audit sans auteur.
- **Notes internes** (`users.manage`) : jamais visibles du membre.
- **Changer le pays** (`users.manage`) : motif obligatoire, journalisé. Le pays
  détermine les missions et les moyens de retrait. Le membre en fait la demande
  depuis son profil ; elle arrive comme une demande d'assistance.
- **Décider d'une vérification** (`users.verify`) : téléphone, identité ou
  approbation du compte ; la décision est tracée et le membre en est informé.
- **Rôles** (`roles.manage`).
- **Fermer toutes les sessions** (`users.manage`).

Les données financières de la fiche n'apparaissent qu'avec `wallets.read`, les
données antifraude qu'avec `fraud.read`.

## Ajustements de solde

**Finances** > **Ajustements** : une personne propose, une autre décide.
Personne n'ajuste son propre solde.

1. **Proposer un ajustement** (`adjustments.request`) : identifiant du membre
   (visible sur sa fiche), montant en dollars (négatif pour retirer, par exemple
   -2.50), motif détaillé (10 caractères au moins).
2. **Approuver** ou **Refuser** (`adjustments.approve`), avec une note. La
   personne qui a proposé peut approuver elle-même seulement si le montant ne
   dépasse pas `adjustments.soloLimit` (5 USD par défaut) ; au-delà, l'écran
   affiche « En attente d'une autre personne ».

Une fois approuvé, l'ajustement est inscrit au registre et le membre est
prévenu. Le rôle Finance peut proposer, pas approuver.

## Contestations

**Contestations** (`disputes.read` ; **Trancher** : `disputes.manage`) :

| Décision | Effet |
|---|---|
| **Passer en examen** | la contestation est prise en charge |
| **Donner raison au membre** | sur une soumission refusée : elle est acceptée et payée ; sinon, la décision contestée n'est pas défaite (une conversion refusée reste refusée) et le membre est dédommagé par une **Indemnisation (USD)** facultative, qui crée une proposition d'ajustement (exige aussi `adjustments.request`) à approuver comme les autres |
| **Rejeter** | la décision contestée est maintenue |

La réponse est communiquée au membre et journalisée. Une contestation tranchée
l'est définitivement, sauf pour une décision sur le compte.

## Assistance

**Assistance** (`support.read` ; réponse : `support.reply`) : les demandes
arrivent triées par priorité (retrait et compte d'abord). On peut répondre, ou
ajouter une **Note interne, invisible du membre**, changer le statut et la
priorité, attribuer ou **Escalader**. Une réponse visible passe la demande en
attente du membre ; sans réponse de sa part, elle est close après 14 jours.

**Messages de contact** : messages du formulaire public, dont les signalements de
faille de sécurité, à marquer comme traités.

## Paramètres

**Paramètres** (`settings.read` ; modification : `settings.manage`, et
`settings.financial` pour les clés financières : répartition des gains, seuils
de retrait, ajustements, parrainage). Chaque modification exige un **Motif**,
conservé avec la valeur avant et après ; l'**Historique** montre les cinquante
dernières.

- **Fonctionnalités** : parrainage, niveaux de vérification, vidéos, retraits en
  cryptomonnaie.
- **Pays** : ouverture du service et de l'inscription, âge minimum (16 à 25 ans),
  notes.
- **Catégories** de missions et leur ordre.

Réglages à connaître : `withdrawals.paused` (suspend tous les retraits),
`platform.maintenance` (met le site en maintenance pour les membres ; l'équipe
garde l'accès), `platform.signupOpen` (ferme les inscriptions).

## Finances

**Finances** (`finance.read`) :

| Écran | Contenu | Action |
|---|---|---|
| **Trésorerie** | ce que Taskora détient, doit et attend, d'après le registre | mouvement de trésorerie (`finance.manage`) |
| **Versements partenaires** | paiements reçus des partenaires, rapprochés de l'attendu | enregistrer (`finance.manage`) |
| **Ajustements** | voir plus haut | |
| **Registre** (`wallets.read`) | toutes les écritures ; une écriture ne se modifie jamais, elle se contre-passe | |
| **Taux de change** | derniers taux ; un retrait garde le taux du jour de sa demande | saisir un taux (`finance.manage`), journalisé |
| **Règles de répartition** | part membre et réserve par partenaire, catégorie ou offre | `settings.financial` |
| **Campagnes** | bonus promotionnels avec budget | `growth.manage` |
| **Moyens de retrait** | seuils, frais, pays, niveau exigé, mode | `settings.financial` ; ouverture seulement après confirmation d'un virement réel ; mode automatique seulement avec un prestataire configuré |

## Contenu

**Contenu** (`content.manage`) :

- **Pages légales** : une nouvelle version remplace celle en vigueur dès sa
  publication ; l'ancienne est conservée. Texte en Markdown ; le HTML et les
  images sont retirés.
- **FAQ** : questions en français et en anglais, ordre, mise en avant ; masquer
  plutôt que supprimer pour un retrait temporaire.
- **Incidents** : alimentent la page de statut. Rester factuel : ce qui ne
  fonctionne pas, pour qui, ce qui est fait.
- **Témoignages** : un membre ne peut publier un avis qu'après un premier
  retrait payé ; l'équipe le relit avant publication et ne le réécrit pas.

## Rapports

**Rapports** (`reports.read`) : finances, partenaires, missions, membres,
retraits, registre comptable, en CSV, Excel ou PDF. **Télécharger** produit le
fichier tout de suite ; archiver le fige tel quel. Les rapports du mois écoulé
sont produits le premier de chaque mois (`reports.monthly`), et un point
quotidien est envoyé à l'équipe chaque matin (`reports.daily`).

**Vue d'ensemble** (`dashboard.read`) : activité, argent et files d'attente.
**Analyses** (`reports.read`) : tendances détaillées.

## Système

- **Journal d'audit** (`audit.read`) : toute modification sensible, avec son
  auteur, son motif et l'état avant et après. Il ne se modifie pas et n'est
  jamais purgé.
- **Accès à l'administration** (`audit.read`) : chaque requête de l'équipe,
  conservée selon `privacy.logRetentionDays`.
- **Tâches planifiées** (`system.manage`) : synchronisations, libération des
  gains, rapprochement des paiements, contrôle du registre, purges. On peut
  lancer une tâche tout de suite ou la désactiver. Une tâche en échec prévient
  l'équipe. Lancer ou désactiver une tâche est inscrit au journal d'audit.

## Écrans

Tous les écrans prévus par l'API existent dans l'administration web. Deux
points d'usage :

- en préproduction et en production, tout compte de l'équipe sans double
  authentification voit l'écran « Double authentification requise », quel que
  soit son rôle ;
- la création d'un compte de l'équipe n'a pas d'écran : elle passe par
  `npm run admin:create` ou par l'attribution d'un rôle à un compte existant.

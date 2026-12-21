# Sécurité

Mesures de sécurité telles qu'elles sont codées, et raisons de ces choix. Pour
la configuration des secrets, voir aussi
[../architecture/configuration.md](../architecture/configuration.md).

## Sessions

| Élément | Valeur |
|---|---|
| Cookie de session | `taskora_session` : `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` selon `cookieSecure` (vrai par défaut quand `WEB_URL` est en https), expiration égale à celle de la session |
| Durée | 30 jours pour un membre, 12 heures pour un compte de l'équipe |
| Stockage | seule l'empreinte SHA-256 du jeton est en base ; un jeton volé dans une sauvegarde ne sert à rien |
| Appareil | cookie `taskora_device` (`HttpOnly`, `Lax`, deux ans) ; une connexion depuis un nouvel appareil est notifiée au membre |
| Application mobile | avec l'en-tête `x-taskora-client: app`, le jeton est rendu dans la réponse et renvoyé en `Authorization: Bearer` ; un navigateur ne le voit jamais |

Le membre voit ses sessions et ses appareils dans Paramètres > Sécurité, peut
fermer une session, toutes les autres, ou bloquer un appareil. Un changement ou
une réinitialisation de mot de passe ferme les autres sessions.

## Protection contre la falsification de requête (CSRF)

Toute requête qui n'est ni `GET`, ni `HEAD`, ni `OPTIONS`, et qui n'est pas
authentifiée par un jeton `Bearer`, doit porter l'en-tête `x-taskora-csrf: 1`.
Si elle porte un en-tête `Origin`, celui-ci doit être l'origine de `WEB_URL`,
une origine de `ALLOWED_ORIGINS` ou celle de `API_URL`. Sinon : 403 `CSRF`
(`apps/api/src/http/guard.ts`). Un formulaire d'un autre site ne peut pas
ajouter d'en-tête personnalisé : la règle suffit, sans jeton à synchroniser.

Les notifications des partenaires et des prestataires de paiement en sont
exemptées : elles sont authentifiées par leur signature.

## Limites de débit

Une limite globale de 600 requêtes par minute et par adresse IP s'applique à
toute l'API, sauf aux notifications de partenaires et aux sondes de santé.
Au-delà : 429 `RATE_LIMITED` avec l'en-tête `Retry-After`. Les limites métier :

| Action | Limite |
|---|---|
| Connexion | 30 par 15 minutes et par IP ; vérification anti-robot après 5 échecs sur une adresse ; pause de 15 minutes après 15 échecs |
| Inscription | 8 par heure et par IP |
| Renvoi du lien de confirmation | 4 par heure |
| Mot de passe oublié | 10 par heure et par IP ; réinitialisation 20 par heure et par IP |
| Réauthentification | 10 par 15 minutes et par compte |
| Démarrage de mission | 60 par heure |
| Ajout d'un moyen de retrait | 6 par jour |
| Demande de retrait | 12 par heure |
| Demande d'assistance | 10 par jour ; 40 messages par heure |
| Contestation | 8 par jour |
| Export des données | 2 par jour |
| Envoi de fichier | 60 par heure |
| Formulaire de contact | 5 par heure et par IP |

Les compteurs vivent dans Redis (en mémoire en développement). Derrière un
proxy, `TRUST_PROXY` doit compter exactement les proxys de confiance, sinon
toutes les requêtes semblent venir de la même adresse.

## Mots de passe

- Algorithme : scrypt, N = 2^17, r = 8, p = 1, sel de 16 octets, clé de 32
  octets (`packages/core/src/platform/crypto.ts`). Un hachage aux paramètres
  dépassés est refait à la connexion suivante.
- Règles : 12 caractères au moins, 128 au plus, au moins 5 caractères
  distincts, suites triviales refusées. La longueur prime sur les symboles
  imposés.
- Pour une adresse inconnue, le serveur consomme le même temps de calcul que
  pour une vraie : le délai de réponse ne révèle pas qui a un compte.
  L'inscription répond de même façon que l'adresse soit libre ou prise ; le
  titulaire existant est prévenu par e-mail.

## Double authentification

- TOTP (RFC 6238) : SHA-1, 6 chiffres, période de 30 secondes, une période de
  tolérance de part et d'autre.
- Un code accepté est réservé 120 secondes : il ne peut pas être rejoué.
- À l'activation, 10 codes de secours à usage unique sont remis une seule fois ;
  seule leur empreinte est conservée. Le secret TOTP est chiffré.
- Activer la double authentification ferme les autres sessions. La désactiver
  exige une réauthentification, suspend les retraits pendant
  `withdrawals.passwordCooldownHours`, et est refusé à un compte de l'équipe en
  préproduction et en production.
- Après le mot de passe, le code doit être saisi dans les 5 minutes, en 5
  essais au plus.

**Équipe.** En préproduction et en production, toute route de l'administration
exige une session ouverte avec la double authentification (CDC 4.5), quelle que
soit la permission. En développement, cette exigence est levée pour tester.

## Réauthentification

Avant une action sensible, le serveur redemande, dans cet ordre : le code de
double authentification si elle est active, sinon le mot de passe, sinon (compte
ouvert avec Google seulement) un code à six chiffres envoyé par courriel, valable
dix minutes et à usage unique (`POST /auth/reauth-code`, cinq envois par heure).

Elle est exigée pour : l'ajout d'un moyen de retrait, l'activation et la
désactivation de la double authentification, la définition d'un premier mot de
passe, le changement d'adresse e-mail et la demande de suppression du compte.
Une demande de retrait redemande le code de double authentification quand elle
est active.

## Rôles et permissions

Le code ne teste jamais un rôle, seulement des permissions
(`packages/shared/src/permissions.ts`, CDC 2.5). Rôles fournis :

| Rôle | Périmètre |
|---|---|
| `USER` | son seul espace |
| `SUPPORT` | lecture des membres, missions, conversions, contestations et retraits ; examen des soumissions ; réponse aux demandes |
| `FINANCE` | retraits (examen et paiement), trésorerie, proposition d'ajustement, lecture des alertes et rapports |
| `ADMIN` | toutes les permissions |

D'autres rôles se composent dans Rôles et permissions ; `ADMIN` et `USER` ne se
modifient pas. Nul ne peut accorder une permission qu'il n'a pas, le dernier
administrateur ne peut pas être retiré, et un changement de rôles ferme les
sessions de la personne. Agir sur le statut d'un membre de l'équipe exige
`roles.manage`.

Règles de séparation codées :

- personne ne traite son propre retrait, n'ajuste son propre solde ni n'examine
  sa propre soumission ;
- au-delà de `withdrawals.dualApprovalAbove`, celui qui a approuvé un retrait ne
  peut pas le payer ;
- au-delà de `adjustments.soloLimit`, celui qui a proposé un ajustement ne peut
  pas l'approuver.

## Journaux

| Journal | Contenu | Conservation |
|---|---|---|
| Audit (`audit_logs`) | toute modification sensible : auteur, action, état avant et après, motif, IP, identifiant de requête ; écrit dans la même transaction que l'action | jamais purgé ; ligne non modifiable (déclencheur SQL) |
| Accès à l'administration (`admin_logs`) | chaque requête de l'équipe sur `/admin/` : méthode, chemin, statut, durée | `privacy.logRetentionDays` (365 jours, 30 au minimum) |
| Évènements de sécurité | connexions, échecs, changements de mot de passe, d'adresse, de double authentification | même durée |
| Historique des paramètres | chaque valeur modifiée, avant et après, avec motif | jamais purgé ; non modifiable |

Les journaux applicatifs masquent les champs `password`, `token`, `secret`,
`authorization`, `cookie`, `destination` et `code`, ainsi que les en-têtes
`Authorization` et `Cookie` (`packages/core/src/platform/context.ts`).

## Chiffrement au repos

- **Données chiffrées** : clés des partenaires, secrets TOTP, destinations des
  moyens de retrait et des retraits. AES-256-GCM, format
  `v1.<clé>.<iv>.<tag>.<données>`.
- **Trousseau** : `ENCRYPTION_KEYS`, liste `identifiant:clé base64` séparée par
  des virgules ; la première clé chiffre, toutes déchiffrent.
- **Rotation** (`npm run secrets:rotate`) en deux temps :
  1. la commande affiche un nouveau trousseau (nouvelle clé en tête) sans rien
     modifier ; on le déploie sur l'API et tous les processus de fond ;
  2. `npm run secrets:rotate -- --reencrypt` réécrit chaque secret avec la
     nouvelle clé ; l'ancienne peut alors être retirée.
- **`HASH_SECRET`** sert aux empreintes HMAC-SHA256 (adresses IP, appareils,
  destinations) que l'on compare sans jamais déchiffrer. Il ne peut pas tourner :
  le changer rendrait toutes les empreintes existantes méconnaissables (doublons
  de destination, blocages, détection d'appareils partagés).

## Fichiers

Les fichiers (avatars, justificatifs, pièces de support, preuves de paiement,
exports) sont stockés sur R2 ou, en développement, dans un dossier local. Aucun
n'a d'URL publique : la lecture passe par `GET /api/v1/files/{id}`, réservée au
titulaire ou à l'équipe dont la permission couvre l'usage du fichier. Réponse :
`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, et une
politique de contenu en `sandbox`. Le type réel est contrôlé par les premiers
octets (PNG, JPEG, WebP, PDF). Tailles : 2 Mo pour un avatar, 8 Mo pour un
justificatif, une pièce de support ou une preuve de paiement.

## En-têtes HTTP

**Site** (`apps/web/next.config.ts`) :

| En-tête | Valeur |
|---|---|
| Content-Security-Policy | `default-src 'self'` ; scripts `'self' 'unsafe-inline'` et Cloudflare Turnstile (`'unsafe-eval'` en développement seulement) ; images `'self' data: blob: https:` ; cadres `'self'`, Turnstile et `https:` (murs d'offres des partenaires) ; `frame-ancestors 'none'` ; `object-src 'none'` ; `base-uri` et `form-action` limités à `'self'` |
| X-Content-Type-Options | `nosniff` |
| Referrer-Policy | `strict-origin-when-cross-origin` |
| Permissions-Policy | caméra, micro, géolocalisation et paiement désactivés |
| Strict-Transport-Security | deux ans, sous-domaines inclus, hors développement |

**API** (`apps/api/src/app.ts`) : Helmet, avec `default-src 'none';
frame-ancestors 'none'` et `Cross-Origin-Resource-Policy: same-site`. CORS limité
aux origines connues, avec cookies.

## Antifraude (CDC 12)

Un signal n'est pas une preuve. Chaque signal a un poids ; la somme sur la
période donne un niveau :

| Niveau | Score |
|---|---|
| `CRITICAL` | au moins `fraud.blockScore` (80) |
| `HIGH` | au moins `fraud.reviewScore` (50) |
| `MEDIUM` | au moins la moitié de `fraud.reviewScore` |
| `LOW` | en dessous |

- Un VPN pèse 5 points, niveau faible : seul, il ne déclenche rien. Une adresse
  IP partagée est seulement notée, y compris pour le parrainage.
- Certains signaux retiennent un gain jusqu'à une décision humaine (voir
  [../integrations/partners.md](../integrations/partners.md)).
- Le niveau `CRITICAL` sur un compte actif le fait passer au statut `LIMITED`
  (fonctions réduites, retraits impossibles), inscrit au journal d'audit, et le
  membre est invité à une vérification. Le code ne suspend et ne bannit jamais
  de lui-même.
- Une suspension ou un bannissement est une décision de l'équipe, avec un motif
  communiqué au membre. Une suspension a toujours une date de fin. Le
  portefeuille est gelé, jamais vidé.
- Une alerte ne se clôt (confirmée ou écartée) qu'avec une résolution écrite.
- Voie de recours : le membre conteste depuis Contestations, y compris une
  décision sur son compte, que l'on peut contester de nouveau après une
  première décision. Un compte banni ne peut plus se connecter ; le message de
  connexion l'oriente vers la page Contact.

## Données personnelles

- **Export** : depuis Paramètres > Données personnelles, au plus deux demandes
  par jour. La tâche `privacy.requests` (chaque jour à 4 h UTC) produit un
  fichier JSON (montants en micro-dollars) ; il est supprimé après 7 jours.
- **Suppression** : exige une réauthentification et aucun retrait en cours.
  Elle est programmée à `privacy.deletionGraceDays` jours (30). Toutes les
  sessions sont fermées ; se reconnecter pendant le délai annule la demande.
  À l'échéance, le compte est anonymisé : identité, téléphone, fichiers,
  sessions, appareils, notifications, journal de sécurité, destinations,
  réponses aux micro-tâches et messages de support sont effacés ou remplacés.
  Les écritures du registre restent, rattachées à un compte sans identité. Le
  solde restant est perdu.
- **Conservation** (tâche `privacy.retention`, chaque jour à 5 h UTC) :

| Donnée | Durée |
|---|---|
| Sessions expirées / révoquées | 30 jours / 90 jours |
| Jetons à usage unique | 7 jours |
| Journaux de sécurité, d'accès, d'e-mails, évaluations de risque, IP et navigateur des clics | `privacy.logRetentionDays` (365, minimum 30) |
| Notifications lues | 180 jours |
| Corps des notifications de partenaires | `privacy.webhookRetentionDays` (180, minimum 60) |
| Journaux de synchronisation | 90 jours |
| Audit, registre, historique des paramètres | jamais |

## Signaler une faille

Le formulaire de contact public propose le sujet « Signaler une faille de
sécurité ». Le message arrive dans l'administration, écran Messages de contact,
sans alerte particulière : l'équipe doit consulter ce sujet en priorité. Il
n'existe pas encore d'adresse dédiée ni de fichier `security.txt`.

Pour un signalement :

- décrire la faille, les étapes pour la reproduire et l'impact supposé ;
- ne pas accéder aux données d'autres membres au-delà de ce qui est nécessaire
  pour démontrer la faille, ni les conserver ;
- ne pas tester sur des retraits réels.

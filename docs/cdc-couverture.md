# Couverture du cahier des charges v1.0

État au 18 décembre 2026. « Fait » veut dire présent dans le code et couvert
par les vérifications du dépôt (types, lint, tests, parcours e2e). Aucune
ligne « Fait » ne vaut validation commerciale, juridique ou financière : ces
validations relèvent de l'exploitant (CDC 29, phase 7).

## Fonctions

| CDC | Sujet | État | Remarque |
|---|---|---|---|
| 2 | Rôles, permissions | Fait | Visiteur, membre, administrateur, « Modérateur / Support » prédéfini, finance ; RBAC par permissions, rôles personnalisables, permissions sensibles signalées. Le support et la modération ne touchent ni aux soldes ni aux paiements. |
| 3.1–3.2 | Site public | Fait | Accueil, fonctionnement, missions, moyens de retrait, FAQ, contact, aide, CGU, confidentialité, cookies, récompenses, retraits, antifraude, parrainage, statut, à propos. Statistiques calculées sur la base, jamais inventées ; témoignages publiés seulement s'ils viennent de membres et sont approuvés. |
| 3.3 | SEO | Fait | Plan du site, robots, Open Graph, JSON-LD, adresses localisées ; espaces privés non indexés. |
| 4 | Comptes | Fait | Inscription, Google, vérification d'adresse, Turnstile, limites de tentatives, réinitialisation, sessions, appareils, alertes, double authentification TOTP et codes de secours, niveaux de vérification (adresse, téléphone, identité déléguée), suspension. |
| 5 | Tableau de bord | Fait | Soldes, compteurs, gains par période tirés du registre, activité, missions recommandées. |
| 6 | Missions | Fait | Catalogue filtré par pays et appareil, recherche, filtres, identifiant de suivi unique par clic, micro-tâches internes avec justificatifs, historique, retrait des missions expirées. |
| 6.1 E | Vidéos rémunérées | Désactivé | Catégorie présente, drapeau `videos` coupé : à n'activer qu'avec un partenaire qui autorise la rémunération. AdMob n'est jamais utilisé pour payer. |
| 7 | Partenaires | Fait (code) | Adaptateurs BitLabs, CPX Research, AdGem, Torox, Lootably, adaptateur configurable. Rappels authentifiés, idempotents, rejouables ; réconciliation. **Aucun partenaire n'est actif** : contrat et clés de l'exploitant requis. |
| 8 | Récompenses | Fait | Répartition 65 / 25 / 10 réglable et historisée, retenue par partenaire, statuts, réversions justifiées. |
| 9 | Portefeuille | Fait | Registre en partie double, soldes dérivés, export CSV, reçus. |
| 10 | Retraits | Fait (code) | Méthodes avec délai de sécurité, plafonds, double authentification, chaîne de statuts, clé d'idempotence, réconciliation des issues inconnues, traitement manuel tracé. |
| 11 | Paiements | Partiel | Connecteurs PayPal Payouts et Airtel Money ; MVola et Orange Money en traitement manuel faute d'API de versement publique ; crypto en manuel, drapeau coupé. Voir `docs/integrations/payments.md`. |
| 12 | Antifraude | Fait | Signaux (appareils, IP, réputation, vitesse, partage de destination), score et niveaux, revue humaine, blocages tracés, contestations. Un VPN seul n'est jamais une preuve. |
| 13 | Parrainage | Fait | Code, lien, QR code ; prime fixe ou pourcentage des gains validés du filleul, conditions d'activité, plafond mensuel, auto-parrainage détecté. |
| 14 | Notifications | Fait | Interne, courriel, push web ; SMS par passerelle configurable. Préférences par type, les avis obligatoires restent actifs. |
| 15 | Support | Fait | Demandes avec pièces jointes, catégories, fermeture automatique, FAQ administrable, contestations. |
| 16 | Administration | Fait | Indicateurs, utilisateurs, partenaires, missions, conversions, micro-tâches, retraits, finance, antifraude, contenus, réglages historisés, rapports, système, journal d'audit. |
| 17 | International | Fait | Français et anglais, pays activables, montants en USD, taux de change relevés et historisés. |
| 21 | Sécurité, données | Fait | Voir `docs/security/README.md`. Export et suppression des données, conservation limitée. |
| 22 | Automatisations | Fait | 16 tâches programmées rejouables. Voir `docs/architecture/overview.md`. |
| 23 | Design | Fait | Système de design documenté (`docs/architecture/design-system.md`), clair et sombre, PWA (manifeste, service worker, page hors ligne), états de chargement, d'erreur et vides. |
| 24 | Rapports | Fait | Exports CSV, Excel et PDF (registre et retraits limités à CSV et Excel). |
| 26 | Tests | Fait | Unitaires, intégration sur PostgreSQL réel (dont les tests financiers obligatoires), parcours e2e dans Chrome. |
| 27 | Déploiement | Fait | Image Docker, composition, CI, préproduction automatique, production manuelle avec garde-fou financier, sauvegardes et test de restauration. |
| 28 | Maintenance | Fait | `docs/architecture/maintenance.md`, supervision dans `infrastructure/monitoring`. |

## Hors de ce livrable

| CDC | Sujet | Raison |
|---|---|---|
| 30 P2, 34 | Application mobile native (Android, iOS) | Phase ultérieure. L'API `/api/v1` et `packages/core` sont prêts à être consommés par une application. |
| 30 P2, 34 | Espace annonceur, campagnes directes, API publique pour annonceurs | Phase ultérieure ; demande un modèle de facturation et un contrat annonceur. |
| 30 P2 | Gamification au-delà des niveaux | Les niveaux d'expérience existent (drapeau `levels`, sans effet financier) ; badges et défis non faits. |

## Ce qui dépend de l'exploitant

- Contrats et clés des partenaires ; au moins deux partenaires approuvés avant
  le lancement (CDC 30 P0).
- Confirmation écrite de chaque prestataire de paiement pour les versements
  vers chaque pays (CDC 31, critère 20).
- Identité légale de l'exploitant, relecture juridique des textes publics,
  formalités de protection des données (CDC 25).
- Hébergement, domaines, secrets de production, comptes SMTP, R2, Turnstile,
  Sentry.
- Tests avec des utilisateurs pilotes et ouverture progressive des pays
  (CDC 29, phase 7).

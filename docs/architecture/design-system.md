# Système de design

Les écrans de Taskora (site public, espace membre, administration) partagent un
même jeu de jetons et de composants, rangés dans `packages/ui`. Ce document dit
lesquels utiliser et pourquoi, pour que les pages à venir (tableau de bord,
missions, portefeuille, historique des gains, retraits, parrainage, profil,
paramètres, administration) restent cohérentes avec les écrans de compte.

## Jetons de couleur

Définis dans `packages/ui/src/styles.css`, exposés à Tailwind sous le même nom
(`bg-card`, `text-muted`, `border-line`…). Aucune couleur n'est écrite en dur
dans un composant.

| Jeton | Sombre | Clair | Usage |
|---|---|---|---|
| `canvas` | `#0C1428` | `#FFFFFF` | Fond de page |
| `surface` | `#101A30` | `#F5F7FC` | Fond secondaire, bandeaux, survol |
| `card` | `#18243B` | `#FFFFFF` | Cartes, dialogues, menus, notifications |
| `field` | `#101A30` | `#FFFFFF` | Fond des champs de saisie |
| `sunken` | `#0A1122` | `#EDF0F7` | Creux : jauges, badges neutres, squelettes |
| `ink` | `#F5F7FF` | `#0C1428` | Texte principal |
| `ink-2` | `#D2D9EA` | `#2F3A55` | Texte courant moins appuyé |
| `muted` | `#A5B2CB` | `#5A6680` | Texte secondaire, légendes, icônes de liste |
| `line` | `#293650` | `#E2E7F1` | Filets et bordures |
| `line-strong` | `#36466A` | `#C8D0E0` | Bordure des champs |
| `accent` | `#5B7CFF` | `#3D5CE6` | Liens, focus, contours, éléments actifs |
| `accent-solid` | `#4A66F0` | `#3D5CE6` | Fond plein sous texte blanc (bouton principal, pastilles) |
| `gain` | `#22C58B` | `#0A7F55` | Gains et récompenses, rien d'autre |
| `highlight` | `#FFAB45` | `#A65F00` | Ambre, rare : récompense en attente, point important |
| `warn`, `danger` | | | Avertissement, erreur |

Deux règles :

- **Un seul bleu d'action.** Le bleu domine ; l'ambre et le vert sont des
  signaux, pas des couleurs de décor.
- **`accent` n'est pas un fond sous du texte blanc en sombre** : `#5B7CFF`
  n'offre que 3,6:1 avec le blanc. Pour un fond plein, `accent-solid` (4,7:1).

Le bandeau de marque (panneau droit des écrans de compte, bandeau d'accueil)
reste sombre dans les deux thèmes. Sur les écrans de compte, il porte la classe
`dark`, qui fige les jetons sombres dans son sous-arbre : badges, gains et
filets y gardent leur contraste même en thème clair.

## Typographie

Une seule famille, **Manrope** (variable, déjà livrée avec l'application). La
hiérarchie passe par la graisse et le corps, pas par un changement de police.
Les montants prennent la classe `tabular` (chiffres à chasse fixe).

## Composants

Tous exportés par `@taskora/ui`.

| Composant | Rôle |
|---|---|
| `Button` | Variantes `primary` (une par écran), `secondary`, `ghost`, `danger`, `danger-outline`, `link`. Taille `lg` (48 px) pour l'action principale d'un formulaire. `pending` affiche une roue et bloque le bouton. |
| `Input`, `Select`, `Textarea`, `Checkbox`, `Field` | `Field` relie étiquette, aide et erreur au contrôle pour les lecteurs d'écran. Texte à 16 px et hauteur de 44 px sur petit écran : Safari ne zoome pas, la cible tactile est confortable. |
| `Notice` | Message dans le flux, filet coloré à gauche, icône de la même couleur, titre court facultatif. Tons `info`, `success`, `warning`, `danger`. |
| `Badge` | Statut discret. Tons `neutral`, `info`, `success`, `warning`, `danger`, `highlight`, `violet`. |
| `Dialog*`, `Menu*`, `Switch` | Dialogue, menu ancré, interrupteur. |
| `toast` / `Toaster` | Notification passagère après une action qui a abouti ou échoué. |
| `Skeleton`, `Loader`, `Spinner`, `EmptyState` | Chargement et état vide. Dans une `Card`, `EmptyState` perd ses filets pour ne pas doubler le bord de la carte. |
| `Card`, `CardHeader` | Surface `bg-card`, filet fin, rayon modéré, ombre `shadow-card`. `interactive` ajoute au survol un déplacement d'un pixel et l'ombre `shadow-card-hover`. `CardHeader` : titre, description et action, séparés du contenu par un filet. |
| `Segmented` | Choix exclusif court (période d'un graphique, plage d'analyse) en boutons `aria-pressed`. |

Composants de l'application, dans `apps/web/src/components` :

| Composant | Rôle |
|---|---|
| `AppShell` (`app/shell.tsx`) | Barre latérale repliable sur grand écran (choix gardé dans le navigateur), fil d'Ariane, barre d'accès rapide en bas d'écran sur mobile. Partagée par l'espace membre et l'administration. |
| `PageHeader`, `StatCard`, `Metrics`, `TabNav`, `Details` (`app/page.tsx`) | Titre de page ; indicateur en carte (icône, valeur, précision, lien facultatif) ; bande de chiffres ; onglets reliés à des adresses ; liste libellé-valeur. |
| `OfferCard`, `OfferGrid` (`member/offers.tsx`) | Carte de mission homogène : visuel, titre, partenaire, description, catégorie, durée, récompense en `text-highlight`, « Commencer ». |
| `SettingsSection` (`member/settings.tsx`) | Rubrique de réglages : intitulé à gauche, contrôle à droite. |

Couleurs de valeur : `text-gain` pour un gain ou une opération réussie,
`text-highlight` pour une récompense ou un point à regarder, `text-danger`
pour une erreur. Un crédit, un débit et une opération en attente se
distinguent aussi par une icône et un libellé : jamais par la couleur seule.

Les chiffres affichés viennent toujours de l'API. L'assistant de
l'administration (`admin/screens/assistant.tsx`) applique des seuils écrits
dans le code et ne propose que des liens : il ne déclenche aucune écriture.

Messages : on n'affiche une confirmation qu'après une action réellement
aboutie. Un échec réseau ne doit jamais produire « lien envoyé ».

## Animations

Utilitaires de `styles.css`, à réutiliser plutôt qu'à réinventer :

| Classe | Usage |
|---|---|
| `animate-rise` | Entrée d'un bloc : section, carte, formulaire |
| `animate-fade` | Apparition sans déplacement : message, ligne |
| `animate-pop` | Ouverture d'un menu ou d'un dialogue |
| `animate-fill` | Remplissage d'une jauge depuis la gauche |
| `stagger-1` … `stagger-6` | Cascade, six éléments au plus |

Courtes (150 à 400 ms), quelques pixels et de l'opacité, jamais de rebond.
La réduction d'animation demandée par le système est respectée globalement.
Le passage clair/sombre est fondu en 220 ms par la classe `theme-switching`,
posée par `apps/web/src/lib/theme.ts` le temps de la bascule seulement.

## Écrans de compte

`apps/web/src/components/auth/shell.tsx` : formulaire à gauche (52 %, largeur
utile 440 px), présentation à droite (48 %) avec un aperçu de l'espace membre.
L'aperçu affiche des montants fictifs, écrits dans le composant et légendés
« Démo · montants fictifs » : il ne lit aucune donnée. Sous 1024 px de large,
la présentation disparaît et le formulaire s'aligne en haut, pour ne pas sauter
à l'ouverture du clavier.

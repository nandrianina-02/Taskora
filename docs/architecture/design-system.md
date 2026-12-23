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

Tout passe par `packages/ui/src/styles.css` ; rien ne s'invente au cas par
cas, et aucune bibliothèque d'animation n'est ajoutée : CSS et les
transitions de vue de React suffisent.

### Durées

Jetons de `:root`, à utiliser tels quels (`duration-(--motion-control)`) :

| Jeton | Valeur | Usage |
|---|---|---|
| `--motion-micro` | 140 ms | Survol, champ, élément de menu |
| `--motion-control` | 180 ms | Bouton, menu, onglet, carte |
| `--motion-modal` | 240 ms | Boîte de dialogue |
| `--motion-disclosure` | 260 ms | Contenu repliable qui se déplie ou se replie |
| `--motion-page` | 260 ms | Changement d'écran |
| `--motion-section` | 460 ms | Bloc qui entre au défilement |
| `--motion-exit` | 140 ms | Toute sortie, plus courte qu'une entrée |

Courbes : `--ease-out-soft` pour une entrée, `--ease-in-soft` pour une
sortie. Seuls `transform` et `opacity` sont animés.

### Utilitaires

| Classe | Usage |
|---|---|
| `animate-rise` | Entrée d'un bloc : section, carte, formulaire |
| `animate-fade` | Apparition sans déplacement : message, ligne |
| `animate-pop` | Ouverture d'un menu |
| `animate-dialog` | Ouverture d'une boîte de dialogue |
| `animate-fade-out`, `animate-pop-out` | Fermeture (`data-[state=closed]:`) ; Radix attend la fin |
| `animate-fill` | Remplissage d'une jauge depuis la gauche |
| `animate-celebrate` | Évènement réel tout juste survenu, une seule fois |
| `animate-drift` | Flottement lent des illustrations de l'accueil, seule boucle du site |
| `stagger-1` … `stagger-6` | Cascade, six éléments au plus |

Les lignes de tableau (`tbody > tr.animate-fade`) se décalent seules sur les
six premières.

### Mécanismes

- **Changement de page** : chaque `template.tsx` passe par
  `PageTransition` (`<ViewTransition>` de React). La vue qui part s'efface,
  celle qui arrive entre en fondu ; l'en-tête et la navigation ne bougent
  pas. Un filtre qui change l'adresse ne rejoue rien (`default="none"`).
- **Entrée au défilement** : un élément `data-reveal` garde ses animations en
  attente jusqu'à ce qu'il soit vu. `Section` (site public) et `Block`
  (espace membre, administration) le posent d'office. Un seul observateur,
  `RevealOnScroll`, monté dans le layout racine, suit aussi les blocs chargés
  après coup. Sans JavaScript, à l'impression ou avec la réduction
  d'animation, tout s'affiche aussitôt.
- **Célébrations** : `useCelebrateOnce` (`lib/celebrate.ts`) ne salue un
  évènement qu'une fois par navigateur et seulement s'il date de moins de
  14 jours ; `useLevelUp` compare au niveau de la dernière visite. Jamais de
  célébration sur un chiffre fictif.
- **Parallaxe** : `Parallax`, quelques pixels, réservée aux illustrations de
  l'accueil.
- **Onglets** : `useActiveIndicator` fait glisser le filet (`TabNav`,
  `SubNav`) ou la pastille (`Segmented`, menu des réglages) vers l'élément
  actif, repéré par `aria-current` ou `aria-pressed`. Une clé de mémoire le
  fait partir de l'ancien onglet même quand l'écran est remonté ; sur
  mobile, l'onglet actif est ramené dans la partie visible de la barre.
  Tant que la mesure n'est pas faite, l'onglet garde son propre soulignement.
- **Solde** : `Balance` (tableau de bord, portefeuille) fait défiler le
  montant depuis le solde vu à la visite précédente (`useBalanceSince`,
  mémorisé par compte dans le navigateur), jamais depuis zéro ; une hausse
  s'annonce « +X depuis votre dernière visite ». Première visite : le
  montant s'affiche sans défiler.
- **Boîtes de dialogue et tiroirs** : `DialogContent` prend un
  `placement`. `dialog` (par défaut) est une boîte centrée qui devient,
  sous 640 px, un panneau ancré en bas ; `drawer-left` et `drawer-right`
  sont les menus de navigation pleine hauteur, qui glissent depuis leur
  bord. Les animations d'entrée et de sortie sont portées par les classes
  `taskora-dialog`, `taskora-drawer-left` et `taskora-drawer-right`.
- **Contenus repliables** : tout `<details>` (FAQ, tableaux de données des
  graphiques) se déplie en hauteur et pose son contenu en fondu, à
  l'ouverture comme à la fermeture (`--motion-disclosure`, 260 ms), sans
  classe à ajouter. Un navigateur sans `::details-content` ouvre d'un coup.
  Les lignes qu'un « Voir plus » révèle entrent en cascade
  (`revealedClass`, `components/app/show-more.tsx`).
- **Compteurs** : `CountBadge` pose le chiffre quand il augmente pendant la
  visite et s'efface quand il retombe à zéro ; rien ne bouge au chargement.

La réduction d'animation demandée par le système est respectée globalement,
transitions de vue comprises. Le passage clair/sombre est fondu en 220 ms par
la classe `theme-switching`, posée par `apps/web/src/lib/theme.ts` le temps
de la bascule seulement.

## Écrans de compte

`apps/web/src/components/auth/shell.tsx` : formulaire à gauche (52 %, largeur
utile 440 px), présentation à droite (48 %) avec un aperçu de l'espace membre.
L'aperçu affiche des montants fictifs, écrits dans le composant et légendés
« Démo · montants fictifs » : il ne lit aucune donnée. Sous 1024 px de large,
la présentation disparaît et le formulaire s'aligne en haut, pour ne pas sauter
à l'ouverture du clavier.

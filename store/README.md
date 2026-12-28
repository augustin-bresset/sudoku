# Fiche Play Store

Tout ce qu'il faut pour publier l'app sur Google Play. Rien ici n'est publié automatiquement.

## Fichiers prêts

| Élément demandé par Play | Fichier | Format |
| --- | --- | --- |
| App Bundle à envoyer | `../sudoku.aab` (produit par `npm run apk`) | AAB signé, API 36 |
| Icône | `icon-512.png` | 512 × 512 PNG |
| Bannière | `feature-graphic-fr.png`, `feature-graphic-en.png` | 1024 × 500 PNG |
| Captures téléphone | `screenshots/fr/*.png`, `screenshots/en/*.png` | 6 × 1080 × 1920 PNG |
| Politique de confidentialité | `../www/privacy.html`, en ligne sur `https://augustin-bresset.github.io/sudoku/privacy.html` | page web FR/EN |

La bannière se régénère avec Chrome :
`google-chrome --headless=new --window-size=1024,500 --screenshot=feature-graphic-fr.png "file://$PWD/feature-graphic.html?lang=fr"`

## Textes de la fiche

### Français

**Nom** (30 caractères max) : Sudoku

**Description courte** (80 max) :
Sudoku hors ligne et sans pub : 6 niveaux, notes, historique et revanches.

**Description complète** (4000 max) :

```
Un sudoku simple et soigné, comme sur un cahier à petits carreaux. Pas de publicité, pas de compte, pas de connexion : l'application fonctionne entièrement hors ligne et ne collecte aucune donnée.

Six niveaux
• Facile et Moyen, pour se détendre
• Difficile et Expert : alignements, paires, X-Wing, Y-Wing…
• Diabolique : de longues chaînes logiques, sans jamais devoir deviner
• Impossible : des variantes des grilles réputées les plus dures au monde
Chaque grille est créée sur votre téléphone, n'a qu'une seule solution, et son niveau est vérifié par un solveur.

Vos sudokus papier en photo
• Photographiez une grille de journal, vide ou déjà commencée : les chiffres imprimés et manuscrits sont lus sur le téléphone
• Vérifiez, enregistrez, continuez quand vous voulez

Une aide qui explique
• Chaque aide montre comment trouver le chiffre, avec les cases à regarder

Jouer confortablement
• Notes au crayon, remplissage automatique des notes, notes retirées toutes seules quand vous placez un chiffre
• Annulation illimitée
• Surlignage de la ligne, de la colonne, du bloc et des chiffres identiques
• Thème clair ou sombre, en français ou en anglais

Des règles qui ont du sens
• Trois erreurs et la partie est perdue (désactivable)
• Une seule aide par partie, avec confirmation
• Un record ne compte que sur une partie gagnée sans erreur et sans aide

Votre historique
Chaque partie est gardée : temps, erreurs, aide utilisée. Les grilles perdues ou abandonnées vous attendent dans « À retenter » pour une revanche.

Gratuit, sans publicité, sans achat intégré. Code source disponible sur GitHub.
```

### English

**Name**: Sudoku

**Short description**:
Offline, ad-free sudoku: 6 levels, notes, history and rematches.

**Full description**:

```
A simple, carefully made sudoku that looks like a squared school notebook. No ads, no account, no connection: the app works entirely offline and collects no data.

Six levels
• Easy and Medium, to unwind
• Hard and Expert: pointing pairs, pairs, X-Wing, Y-Wing…
• Fiendish: long logic chains, but never any guessing
• Impossible: variants of the world's hardest-rated puzzles
Every puzzle is created on your phone, has exactly one solution, and its level is checked by a solver.

Your paper puzzles, from a photo
• Take a picture of a newspaper puzzle, empty or already started: printed and handwritten digits are read on the phone
• Check, save, and carry on whenever you like

Hints that explain
• Every hint shows how to find the digit, with the cells to look at

Comfortable to play
• Pencil notes, automatic note filling, notes cleared for you when you place a digit
• Unlimited undo
• Highlighting of the row, column, box and matching digits
• Light or dark theme, in English or French

Rules that make sense
• Three mistakes and the game is lost (can be turned off)
• One hint per game, with confirmation
• A record only counts for a game won with no mistakes and no hint

Your history
Every game is kept: time, mistakes, hint used. Lost or abandoned puzzles wait for you in "To retry" for a rematch.

Free, no ads, no in-app purchases. Source code available on GitHub.
```

## Réponses aux questionnaires de la Play Console

- **Catégorie** : Jeux → Réflexion. Tags suggérés : Sudoku, Logique, Réflexion.
- **Annonces** : l'application ne contient pas d'annonces.
- **Accès à l'application** : aucune connexion ni fonctionnalité réservée.
- **Sécurité des données** : l'application ne collecte ni ne partage aucune donnée. La partie, l'historique
  les réglages et les grilles photographiées restent sur l'appareil, et l'app n'a pas la permission d'accéder à internet.
- **Classification du contenu (IARC)** : catégorie Jeu ; répondre non à toutes les questions (violence,
  sexualité, langage, drogues, jeux d'argent, interactions entre utilisateurs, partage de position,
  achats). Résultat attendu : PEGI 3 / Tout public.
- **Public cible** : choisir 13 ans et plus évite les obligations supplémentaires du programme Familles.
  Inclure les moins de 13 ans reste possible, puisque l'app ne collecte rien, mais la vérification est
  plus longue.
- **Politique de confidentialité** : `https://augustin-bresset.github.io/sudoku/privacy.html`.
- **Adresse e-mail de contact** : obligatoire et affichée publiquement ; à choisir.

## Étapes de publication

1. Créer un compte développeur Google Play (25 $ une fois) et vérifier son identité.
2. Créer l'application, langue par défaut français, puis ajouter l'anglais dans la fiche.
3. Accepter la signature d'application Play. La clé locale devient alors la « clé d'importation ».
4. Envoyer `sudoku.aab` dans un test fermé, avec au moins 12 testeurs inscrits pendant 14 jours d'affilée.
5. Remplir la fiche, la classification, le public cible et la sécurité des données (voir ci-dessus).
6. Demander l'accès à la production, puis publier.

L'identifiant `fr.smaug.sudoku` ne pourra plus changer une fois l'app publiée sur Play.

## Clé de signature

La clé est dans `~/Android/keystores/` (fichier `sudoku-release.jks` et mot de passe dans
`sudoku-release.properties`), volontairement hors du dépôt git. **Sauvegardez ces deux fichiers** (gestionnaire de
mots de passe, clé USB) : sans eux, impossible de publier une mise à jour qui s'installe par-dessus la
version existante.

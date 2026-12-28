# Sudoku

Sudoku hors ligne pour téléphone, façon cahier à petits carreaux : chiffres donnés imprimés à l'encre,
vos chiffres en bleu (style imprimé ou manuscrit, au choix dans les Réglages), notes au crayon,
erreurs au stylo rouge. Gratuit, sans publicité, sans compte, sans accès à internet.

## Télécharger

- **Android** (7.0 ou plus récent) : [télécharger sudoku.apk](https://github.com/augustin-bresset/sudoku/releases/latest/download/sudoku.apk),
  puis ouvrez le fichier sur le téléphone.
- **iPhone, ou sans installer d'APK** : [jouer en ligne](https://augustin-bresset.github.io/sudoku/), puis
  Safari → Partager → « Sur l'écran d'accueil » (sur Android : Chrome → ⋮ → « Installer l'application »).
  Après la première visite, le jeu fonctionne hors ligne.

[Politique de confidentialité](https://augustin-bresset.github.io/sudoku/privacy.html) : aucune donnée n'est collectée.

- **6 niveaux** : Facile, Moyen, Difficile, Expert, Diabolique, Impossible. Les grilles sont générées
  sur l'appareil, ont une solution unique, et leur niveau est vérifié par un solveur qui note les
  techniques nécessaires (singletons, alignements, paires, X-Wing, Y-Wing, chaînes d'implications) ;
  les chiffres donnés sont répartis sur toute la grille. Diabolique demande des chaînes, mais jamais de deviner. Impossible sert des variantes
  méconnaissables (chiffres renommés, lignes et colonnes permutées) des grilles réputées les plus
  dures au monde : AI Escargot, Easter Monster, Golden Nugget, grilles d'Arto Inkala…
- **Notes** : bouton « Notes » pour écrire des petits chiffres au crayon ; « Remplir toutes les notes »
  dans le menu ⋯ ; les notes se retirent seules quand vous placez un chiffre (désactivable).
- **Aide expliquée** : l'aide donne une case, son chiffre et la façon de le trouver (singleton,
  élimination par ligne, colonne ou bloc, paires, triplets, X-Wing, Swordfish, Y-Wing, ou preuve par
  l'absurde), en surlignant les cases concernées. Chaque explication part uniquement des chiffres justes déjà
  placés. Seuls quelques coups du niveau Impossible, aux démonstrations trop longues, restent sans explication.
- **Sudokus en photo** : photographiez une grille de journal, vide ou commencée. L'app lit les chiffres
  imprimés et ceux écrits à la main, vous laisse vérifier, puis garde la grille et votre avancement. Si la
  grille est fausse, elle désigne les chiffres à supprimer, ou les suspects quand plusieurs explications se valent.
  Tout se fait sur l'appareil, hors ligne.
- **Règles** : à la 3e erreur la partie est perdue (désactivable) ; une seule aide par partie,
  avec confirmation ; un record de vitesse ne compte que sur une partie gagnée sans erreur ni aide.
- **Historique** : chaque partie gagnée, perdue ou abandonnée est gardée (date, temps, erreurs).
  Les grilles ratées restent dans « À retenter » jusqu'à ce que vous les réussissiez.
- Annuler (illimité), effacer, chronomètre avec pause, surlignage ligne/colonne/bloc et chiffres
  identiques.
- Sauvegarde automatique : on reprend la partie là où on l'a laissée. Les données restent sur
  l'appareil (le navigateur de l'ordinateur et l'app du téléphone ont chacun les leurs).
- Français ou anglais (suit la langue du téléphone, modifiable dans les Réglages).
- Thème clair/sombre, mode paysage, clavier sur ordinateur (1–9, flèches, N pour les notes,
  Retour arrière pour effacer, Ctrl+Z pour annuler).

## Structure

```
www/                 l'application (HTML/CSS/JS, sans dépendance)
  js/engine.js       génération, résolution, évaluation de la difficulté
  js/app.js          interface et logique de jeu
  js/i18n.js         textes de l'interface en français et en anglais
  js/worker.js       génération en arrière-plan (l'écran ne se fige pas)
  js/photos.js       sudokus en photo : prise de vue, vérification, liste enregistrée
  js/vision.js       lecture d'une photo : repérage de la grille, redressement, reconnaissance des chiffres
  js/digits.js       poids du réseau de neurones (produits par tools/vision)
  js/scan-worker.js  lecture en arrière-plan
  sw.js              cache hors ligne (version web installable)
  privacy.html       politique de confidentialité
android/             projet Android (Capacitor 8, cible Android 16)
store/               fiche Play Store : textes, captures, bannière, réponses aux questionnaires
tools/vision/        entraînement et évaluation de la reconnaissance des chiffres
tools/make-icons.sh  régénère toutes les icônes depuis tools/icon.html
.github/workflows/   publication automatique de la version web sur GitHub Pages
```

## Installer l'APK sur Android

1. Téléchargez `sudoku.apk` depuis le téléphone (lien ci-dessus).
2. Ouvrez-le. Android demande d'autoriser l'installation depuis le navigateur ou l'app Fichiers : acceptez.
3. Play Protect peut avertir que l'app ne vient pas du Play Store : « Plus de détails » → « Installer quand même ».

## Développer

```bash
npm install
npm run serve        # http://localhost:8080 dans le navigateur
npm test             # grilles, aides expliquées et lecture d'une photo
export JAVA_HOME=~/Android/jdk-21 ANDROID_HOME=~/Android/Sdk
npm run apk          # produit sudoku.apk et sudoku.aab signés
```

La signature utilise `android/keystore.properties`, un lien vers `~/Android/keystores/sudoku-release.properties`
(hors git, voir `store/README.md`). Sans ce fichier, la version produite n'est pas signée.

Pour une nouvelle version :
1. changez `VERSION` dans `www/sw.js` (mise à jour de la version web installée) ;
2. augmentez `versionCode` et `versionName` dans `android/app/build.gradle` ;
3. `npm run apk`, puis publiez `sudoku.apk` dans une nouvelle Release GitHub.

## Licences des polices

Atkinson Hyperlegible Next (Braille Institute), Young Serif (The Young Serif Project Authors) et Patrick Hand
(Patrick Wagesreiter), sous licence
SIL Open Font License 1.1 — voir `www/fonts/`.

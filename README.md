# Sudoku

Sudoku hors ligne pour téléphone, façon cahier à petits carreaux : chiffres donnés imprimés à l'encre,
vos chiffres en bleu (style imprimé ou manuscrit, au choix dans les Réglages), notes au crayon,
erreurs au stylo rouge.

- **6 niveaux** : Facile, Moyen, Difficile, Expert, Diabolique, Impossible. Les grilles sont générées
  sur l'appareil, ont une solution unique, et leur niveau est vérifié par un solveur qui note les
  techniques nécessaires (singletons, alignements, paires, X-Wing, Y-Wing, chaînes d'implications).
  Diabolique ne garde que les grilles qui résistent même aux chaînes. Impossible sert des variantes
  méconnaissables (chiffres renommés, lignes et colonnes permutées) des grilles réputées les plus
  dures au monde : AI Escargot, Easter Monster, Golden Nugget, grilles d'Arto Inkala…
- **Notes** : bouton « Notes » pour écrire des petits chiffres au crayon ; « Remplir toutes les notes »
  dans le menu ⋯ ; les notes se retirent seules quand vous placez un chiffre (désactivable).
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
  sw.js              cache hors ligne (version web installable)
android/             projet Android généré par Capacitor
tools/make-icons.sh  régénère toutes les icônes depuis tools/icon.html
sudoku.apk           l'application Android prête à installer
```

## Installer sur Android

1. Copiez `sudoku.apk` sur le téléphone (câble USB, Google Drive, e-mail à vous-même…).
2. Ouvrez le fichier depuis le téléphone. Android demande d'autoriser l'installation
   d'applications depuis cette source (Fichiers, Drive, Gmail…) : acceptez.
3. L'icône Sudoku apparaît avec vos autres applications.

Avec un câble USB et le débogage USB activé : `~/Android/Sdk/platform-tools/adb install -r sudoku.apk`.

## Installer sur iPhone (ou Android sans APK)

La version web s'installe comme une application et fonctionne hors ligne, mais elle doit être
hébergée en HTTPS. Par exemple avec GitHub Pages : publiez le dossier `www/`, ouvrez l'adresse dans
Safari, puis Partager → « Sur l'écran d'accueil ». Sur Android : Chrome → ⋮ → « Installer l'application ».

## Développer

```bash
npm install
npm run serve        # http://localhost:8080 dans le navigateur
npm run apk          # recompile sudoku.apk (JAVA_HOME et ANDROID_HOME requis)
```

Pour recompiler l'APK sur cette machine :

```bash
export JAVA_HOME=~/Android/jdk-21 ANDROID_HOME=~/Android/Sdk
npm run apk
```

Après une modification des fichiers web, changez `VERSION` dans `www/sw.js` pour que la version
web installée se mette à jour, et augmentez `versionCode` dans `android/app/build.gradle` pour
pouvoir installer le nouvel APK par-dessus l'ancien.

## Licences des polices

Atkinson Hyperlegible Next (Braille Institute), Young Serif (The Young Serif Project Authors) et Patrick Hand
(Patrick Wagesreiter), sous licence
SIL Open Font License 1.1 — voir `www/fonts/`.

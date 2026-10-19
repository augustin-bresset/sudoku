#!/usr/bin/env bash
# Génère les icônes PWA, les icônes Android et l'écran de démarrage à partir de tools/icon.html.
# Nécessite google-chrome (ou chromium) et ImageMagick.
set -euo pipefail
cd "$(dirname "$0")/.."
CHROME=$(command -v google-chrome || command -v chromium || command -v chromium-browser)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

shot() { # shot <sortie.png> <taille> <grille> <fond 1|0>
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --default-background-color=00000000 --virtual-time-budget=3000 \
    --window-size="$2,$2" --screenshot="$1" \
    "file://$PWD/tools/icon.html?size=$2&grid=$3&bg=$4" >/dev/null 2>&1
}

shot "$TMP/any.png"        1024 0.66 1   # icône pleine
shot "$TMP/maskable.png"   1024 0.54 1   # zone sûre des icônes masquables
shot "$TMP/fg.png"         1024 0.46 0   # premier plan adaptatif Android (108 dp)
shot "$TMP/splash.png"     1024 0.22 1   # écran de démarrage

W=www/icons
mkdir -p "$W"
convert "$TMP/any.png" -resize 512x512 "$W/icon-512.png"
convert "$TMP/any.png" -resize 192x192 "$W/icon-192.png"
convert "$TMP/any.png" -resize 180x180 -background "#eef2f8" -flatten "$W/apple-touch-icon.png"
convert "$TMP/any.png" -resize 48x48 "$W/favicon-48.png"
convert "$TMP/maskable.png" -resize 512x512 "$W/maskable-512.png"

R=android/app/src/main/res
if [ -d "$R" ]; then
  declare -A LEGACY=([mdpi]=48 [hdpi]=72 [xhdpi]=96 [xxhdpi]=144 [xxxhdpi]=192)
  declare -A FG=([mdpi]=108 [hdpi]=162 [xhdpi]=216 [xxhdpi]=324 [xxxhdpi]=432)
  for d in "${!LEGACY[@]}"; do
    s=${LEGACY[$d]}
    convert "$TMP/any.png" -resize "${s}x${s}" \
      \( +clone -alpha extract -fill black -colorize 100 -fill white -draw "roundrectangle 0,0,$((s-1)),$((s-1)),$((s/5)),$((s/5))" \) \
      -alpha off -compose CopyOpacity -composite "$R/mipmap-$d/ic_launcher.png"
    convert "$TMP/any.png" -resize "${s}x${s}" \
      \( +clone -alpha extract -fill black -colorize 100 -fill white -draw "circle $((s/2)),$((s/2)) $((s/2)),0" \) \
      -alpha off -compose CopyOpacity -composite "$R/mipmap-$d/ic_launcher_round.png"
    f=${FG[$d]}
    convert "$TMP/fg.png" -resize "${f}x${f}" "$R/mipmap-$d/ic_launcher_foreground.png"
  done
  # Écrans de démarrage : fond papier, petite grille au centre, recadrés à chaque format.
  for png in $(find "$R" -name splash.png); do
    size=$(identify -format "%wx%h" "$png")
    w=${size%x*}; h=${size#*x}; m=$(( w > h ? w : h ))
    convert "$TMP/splash.png" -resize "${m}x${m}" -gravity center -extent "${w}x${h}" "$png"
  done
fi
echo "Icônes générées."

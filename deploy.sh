#!/bin/bash
# Déploie AirsurfX sur o2switch — airsurfx.xavier-kain.fr
#
# On passe par un dossier d'assemblage pour estampiller le service worker :
# sans numéro de version qui change, un navigateur peut garder l'ancienne coque.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
SSH_KEY="/home/xavier/.ssh/o2switch_key"
REMOTE_USER="wito4771"
REMOTE_HOST="bretelle.o2switch.net"
REMOTE_DIR="/home/wito4771/airsurfx.xavier-kain.fr"
BUILD="$(date -u +%Y%m%d-%H%M%S)"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

rsync -a \
  --exclude '.git' --exclude '.gitignore' --exclude 'node_modules' \
  --exclude 'test' --exclude 'deploy.sh' --exclude 'dev.sh' \
  --exclude 'README.md' --exclude 'package*.json' --exclude '.DS_Store' \
  "$SRC_DIR/" "$STAGE/"

# --- regroupement du JavaScript ---
# L'hébergement mutualisé répond 429 quand le navigateur réclame les seize
# modules ES d'un coup. On ne déploie donc qu'un fichier. Le développement,
# lui, reste en modules : c'est l'artefact qui change, pas le code.
[ -x "$SRC_DIR/node_modules/.bin/esbuild" ] \
  || { echo "ERREUR : esbuild absent — lancer 'npm install' d'abord"; exit 1; }
npx --no-install esbuild "$SRC_DIR/js/main.js" \
  --bundle --format=esm --minify --target=es2020 \
  --outfile="$STAGE/js/app.js" --log-level=warning
[ -s "$STAGE/js/app.js" ] || { echo "ERREUR : bundle vide ou absent"; exit 1; }

find "$STAGE/js" -name '*.js' ! -name 'app.js' -delete
sed -i 's|src="js/main.js"|src="js/app.js"|' "$STAGE/index.html"
grep -q 'src="js/app.js"' "$STAGE/index.html" || { echo "ERREUR : index.html non réécrit"; exit 1; }

sed -i "s|^const APP_SCRIPTS = .*|const APP_SCRIPTS = ['./js/app.js'];|" "$STAGE/sw.js"
grep -q "APP_SCRIPTS = \['./js/app.js'\];" "$STAGE/sw.js" \
  || { echo "ERREUR : liste du service worker non réécrite"; exit 1; }
grep -q "js/main.js" "$STAGE/sw.js" && { echo "ERREUR : modules encore référencés"; exit 1; }

sed -i "s/__BUILD__/$BUILD/" "$STAGE/sw.js"
grep -q "$BUILD" "$STAGE/sw.js" || { echo "ERREUR : service worker non estampillé"; exit 1; }

# Réécrire du code au sed se paie : une substitution incomplète a déjà produit un
# worker au JavaScript invalide — donc aucune mise en cache, aucun hors-ligne — et
# le navigateur ne le signale que dans sa console. On vérifie avant d'envoyer.
node --check "$STAGE/sw.js"     || { echo "ERREUR : service worker invalide après réécriture"; exit 1; }
node --check "$STAGE/js/app.js" || { echo "ERREUR : bundle invalide"; exit 1; }

echo "Bundle : $(du -h "$STAGE/js/app.js" | cut -f1), $(find "$STAGE" -type f | wc -l) fichiers à déployer"

echo "[$(date '+%F %T')] Déploiement de la version $BUILD…"
ssh -i "$SSH_KEY" "$REMOTE_USER@$REMOTE_HOST" "mkdir -p $REMOTE_DIR"

# --delete ne touche que la racine du site ; les carnets synchronisés vivent
# dans ~/.airsurfx-data, un niveau au-dessus, et ne sont donc jamais effacés.
rsync -avz --delete -e "ssh -i $SSH_KEY" "$STAGE/" "$REMOTE_USER@$REMOTE_HOST:$REMOTE_DIR/" \
  | tail -5

echo "[$(date '+%F %T')] Terminé."
curl -s -o /dev/null -w "page      HTTP %{http_code}\n" "https://airsurfx.xavier-kain.fr/" || true
curl -s -o /dev/null -w "worker    HTTP %{http_code}\n" "https://airsurfx.xavier-kain.fr/sw.js" || true
curl -s -w "\n" "https://airsurfx.xavier-kain.fr/api/api.php?op=pull&key=INVALIDE" || true

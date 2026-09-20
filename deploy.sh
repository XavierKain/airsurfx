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

sed -i "s/__BUILD__/$BUILD/" "$STAGE/sw.js"
grep -q "$BUILD" "$STAGE/sw.js" || { echo "ERREUR : service worker non estampillé"; exit 1; }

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

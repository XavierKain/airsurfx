#!/bin/bash
# Deploy AirsurfX to o2switch — airsurfx.xavier-kain.fr
set -euo pipefail

SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
SSH_KEY="/home/xavier/.ssh/o2switch_key"
REMOTE_USER="wito4771"
REMOTE_HOST="bretelle.o2switch.net"
REMOTE_DIR="/home/wito4771/airsurfx.xavier-kain.fr"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Deploying to airsurfx.xavier-kain.fr..."

ssh -i "$SSH_KEY" "$REMOTE_USER@$REMOTE_HOST" "mkdir -p $REMOTE_DIR"

rsync -avz --delete \
  -e "ssh -i $SSH_KEY" \
  --exclude '.git' --exclude '.gitignore' --exclude 'deploy.sh' \
  --exclude 'README.md' --exclude '.DS_Store' \
  "$SRC_DIR/" \
  "$REMOTE_USER@$REMOTE_HOST:$REMOTE_DIR/" \
  2>&1 | tail -5

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Deploy complete!"

HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" "https://airsurfx.xavier-kain.fr/" 2>/dev/null || echo "000")
echo "HTTP status: $HTTP_CODE"
if [ "$HTTP_CODE" = "200" ]; then
  echo "Site live at https://airsurfx.xavier-kain.fr/"
else
  echo "WARNING: Site may not be live yet (subdomain/SSL propagation can take a few minutes)"
fi

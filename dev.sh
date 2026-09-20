#!/bin/bash
# Serveur de développement.
#
# Un simple « ouvrir index.html » ne suffit plus : les modules ES et le service
# worker exigent http(s). Avec PHP on obtient aussi l'API de synchro en local.
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8080}"
if command -v php >/dev/null 2>&1; then
  echo "AirsurfX (avec synchro) → http://localhost:$PORT"
  exec php -S "localhost:$PORT"
else
  echo "PHP absent : la synchro ne répondra pas, le reste fonctionne."
  echo "AirsurfX → http://localhost:$PORT"
  exec python3 -m http.server "$PORT"
fi

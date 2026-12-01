#!/bin/bash

set -euo pipefail

SERVER="192.168.101.125"
USER="root"
REMOTE_DIR="/opt/MakerGateway/MakerGateway"
REMOTE_HOST="${USER}@${SERVER}"
REMOTE_CONTROL_DIR="${REMOTE_DIR}/public/control"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
LOCAL_CONTROL_DIR="${SCRIPT_DIR}/public/control"
DRY_RUN=false

if [ "$#" -gt 1 ] || { [ "$#" -eq 1 ] && [ "$1" != "--dry-run" ]; }; then
    echo "Uso: $0 [--dry-run]" >&2
    exit 1
fi
if [ "${1:-}" = "--dry-run" ]; then
    DRY_RUN=true
fi

if [ "${REMOTE_CONTROL_DIR}" != "/opt/MakerGateway/MakerGateway/public/control" ]; then
    echo "Errore: destinazione di sincronizzazione non consentita." >&2
    exit 1
fi

if [ ! -d "${LOCAL_CONTROL_DIR}" ] || [ -L "${LOCAL_CONTROL_DIR}" ]; then
    echo "Errore: public/control/ locale mancante o collegamento simbolico." >&2
    exit 1
fi
if [ "$(cd -- "${LOCAL_CONTROL_DIR}" && pwd -P)" != "${LOCAL_CONTROL_DIR}" ]; then
    echo "Errore: il percorso locale public/control/ attraversa un collegamento simbolico." >&2
    exit 1
fi
for asset in index.html style.css app.js; do
    if [ ! -f "${LOCAL_CONTROL_DIR}/${asset}" ]; then
        echo "Errore: risorsa locale obbligatoria mancante: ${asset}." >&2
        exit 1
    fi
done

for tool in ssh scp rsync; do
    if ! command -v "${tool}" >/dev/null 2>&1; then
        echo "Errore: comando richiesto non disponibile: ${tool}." >&2
        exit 1
    fi
done

check_remote_control() {
    ssh "${REMOTE_HOST}" sh -s -- "${REMOTE_DIR}" "${REMOTE_CONTROL_DIR}" <<'CHECK'
set -eu
root=$1
target=$2
if [ "$root" != "/opt/MakerGateway/MakerGateway" ] ||
   [ "$target" != "$root/public/control" ] ||
   [ ! -d "$root" ] ||
   [ "$(cd "$root" && pwd -P)" != "$root" ] ||
   [ -L "$root/public" ] || [ -L "$target" ]; then
    echo "Errore: percorso remoto public/control/ non sicuro." >&2
    exit 1
fi
if [ -e "$target" ] && { [ ! -d "$target" ] || [ "$(cd "$target" && pwd -P)" != "$target" ]; }; then
    echo "Errore: destinazione remota public/control/ non valida." >&2
    exit 1
fi
if ! command -v rsync >/dev/null 2>&1; then
    echo "Errore: rsync non disponibile sul server." >&2
    exit 1
fi
CHECK
}

cd -- "${SCRIPT_DIR}"

echo "========================================="
echo " Deploy MakerGateway"
echo "========================================="

check_remote_control
echo "==> Simulazione sincronizzazione public/control/ (incluse rimozioni)"
rsync -av --checksum --delete --itemize-changes --dry-run -- "${LOCAL_CONTROL_DIR}/" "${REMOTE_HOST}:${REMOTE_CONTROL_DIR}/"
if [ "${DRY_RUN}" = true ]; then
    echo "Simulazione completata: nessun file modificato, nessun riavvio."
    exit 0
fi

echo ""
echo "==> Copia server.js"
scp server.js ${USER}@${SERVER}:${REMOTE_DIR}/

echo "==> Copia package.json"
scp package.json ${USER}@${SERVER}:${REMOTE_DIR}/

if [ -f package-lock.json ]; then
    echo "==> Copia package-lock.json"
    scp package-lock.json ${USER}@${SERVER}:${REMOTE_DIR}/
fi

echo "==> Copia routes"
scp routes/*.js ${USER}@${SERVER}:${REMOTE_DIR}/routes/

echo "==> Copia services"
scp services/*.js ${USER}@${SERVER}:${REMOTE_DIR}/services/

echo "==> Inizializza configurazioni mancanti (preserva quelle operative)"
rsync -av --ignore-existing --include='*.js' --exclude='*' -- config/ "${REMOTE_HOST}:${REMOTE_DIR}/config/"

echo "==> Copia configurazioni JSON di esempio"
scp config/*.example.json ${USER}@${SERVER}:${REMOTE_DIR}/config/

echo "==> Copia script amministrativi"
ssh ${USER}@${SERVER} "mkdir -p ${REMOTE_DIR}/scripts ${REMOTE_DIR}/public/control"
scp scripts/*.js ${USER}@${SERVER}:${REMOTE_DIR}/scripts/

echo "==> Copia risorse Universal Remote"
check_remote_control
rsync -av --checksum --delete --itemize-changes -- "${LOCAL_CONTROL_DIR}/" "${REMOTE_HOST}:${REMOTE_CONTROL_DIR}/"

echo "==> Inizializzazione non distruttiva configurazioni operative"
ssh ${USER}@${SERVER} << EOF
set -e
cd "${REMOTE_DIR}"
test -f config/controls.json || cp config/controls.example.json config/controls.json
test -f config/control_users.json || cat > config/control_users.json << 'USERS'
{"users":[]}
USERS
EOF

echo "==> Inizializza cache prenotazioni solo se assente"
rsync -av --ignore-existing -- cache_sync.txt "${REMOTE_HOST}:${REMOTE_DIR}/"

echo ""
echo "==> Riavvio MakerGateway"

ssh ${USER}@${SERVER} << EOF
set -e
cd "${REMOTE_DIR}"

if [ -f package.json ]; then
    npm install --omit=dev
fi

pm2 restart MakerGateway

echo ""
echo "========== PM2 =========="
pm2 status

EOF

echo ""
echo "Deploy completato."

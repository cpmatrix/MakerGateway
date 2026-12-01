#!/bin/bash

SERVER="192.168.101.125"
USER="root"
REMOTE_DIR="/opt/MakerGateway/MakerGateway"

echo "========================================="
echo " Deploy MakerGateway"
echo "========================================="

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

echo "==> Copia config"
scp config/*.js ${USER}@${SERVER}:${REMOTE_DIR}/config/

echo "==> Copia configurazioni JSON di esempio"
scp config/*.example.json ${USER}@${SERVER}:${REMOTE_DIR}/config/

echo "==> Copia script amministrativi"
ssh ${USER}@${SERVER} "mkdir -p ${REMOTE_DIR}/scripts ${REMOTE_DIR}/public/control/icons"
scp scripts/*.js ${USER}@${SERVER}:${REMOTE_DIR}/scripts/

echo "==> Copia risorse Universal Remote"
scp public/control/*.html public/control/*.css public/control/*.js public/control/*.webmanifest ${USER}@${SERVER}:${REMOTE_DIR}/public/control/
scp public/control/icons/*.png ${USER}@${SERVER}:${REMOTE_DIR}/public/control/icons/

echo "==> Inizializzazione non distruttiva configurazioni operative"
ssh ${USER}@${SERVER} << EOF
cd ${REMOTE_DIR}
test -f config/controls.json || cp config/controls.example.json config/controls.json
test -f config/control_users.json || cat > config/control_users.json << 'USERS'
{"users":[]}
USERS
EOF

echo "==> Copia cache prenotazioni"
scp cache_sync.txt ${USER}@${SERVER}:${REMOTE_DIR}/

echo ""
echo "==> Riavvio MakerGateway"

ssh ${USER}@${SERVER} << EOF
cd ${REMOTE_DIR}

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

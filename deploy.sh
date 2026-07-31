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

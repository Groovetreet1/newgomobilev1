#!/usr/bin/env bash
# Démarrage production sur la VM Oracle Cloud (Ubuntu).
# Usage :  cd newgomobilev1 && bash deploy/setup-oracle.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "==============================================="
echo " GoMobile Studio — démarrage Oracle Cloud"
echo "==============================================="

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker n'est pas installé. Sur Ubuntu :"
  echo "  sudo apt update && sudo apt install -y docker.io docker-compose-plugin"
  echo "  sudo systemctl enable --now docker"
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Le plugin docker compose est absent : sudo apt install -y docker-compose-plugin"
  exit 1
fi

# Le dossier storage est un volume monté par le backend.
mkdir -p backend/storage

# Configuration (à éditer avant de lancer en production).
if [ ! -f deploy/.env ]; then
  cp deploy/.env.example deploy/.env
  echo "deploy/.env créé depuis .env.example — pensez à renseigner APP_BASE_URL."
fi

echo
echo "État des fichiers d'authentification :"
for f in users.json auth_secret.key gomobile_settings.json; do
  if [ -f "backend/storage/$f" ]; then
    echo "  OK       backend/storage/$f"
  else
    echo "  MANQUANT backend/storage/$f"
  fi
done
echo "(users.json + auth_secret.key sont indispensables pour conserver les comptes)"
echo

cd deploy
docker compose up -d --build

echo
echo "Conteneurs :"
docker compose ps

echo
echo "Attente du backend…"
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1/api/health >/dev/null 2>&1; then
    echo "Backend prêt : $(curl -fsS http://127.0.0.1/api/health)"
    break
  fi
  sleep 2
done

PUBLIC_IP="$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || echo '<IP-publique>')"
echo
echo "==============================================="
echo " Terminé."
echo " Application : http://$PUBLIC_IP"
echo " Healthcheck : http://$PUBLIC_IP/api/health"
echo " Logs        : cd deploy && docker compose logs -f"
echo "==============================================="

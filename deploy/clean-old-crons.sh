#!/usr/bin/env bash
# Supprime les tâches cron de l'ancien projet (/opt/og) restées sur la VM.
# À exécuter une fois que l'instance est de nouveau Running :
#   bash ~/newgomobilev1/deploy/clean-old-crons.sh
set -euo pipefail

echo "=== Cron avant ==="
crontab -l 2>/dev/null || true

crontab -l 2>/dev/null | grep -v '/opt/og' > /tmp/gomo-cron-clean || true
crontab /tmp/gomo-cron-clean
rm -f /tmp/gomo-cron-clean

echo
echo "=== Cron après ==="
crontab -l 2>/dev/null || true

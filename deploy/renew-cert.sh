#!/usr/bin/env bash
# Renew the Let's Encrypt certificate without stopping nginx (webroot challenge).
# Called by cron on the VM: 0 3 1 * * bash ~/newgomobilev1/deploy/renew-cert.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

docker run --rm \
  -v "$ROOT/certs:/etc/letsencrypt" \
  -v "$ROOT/certs/www:/var/www/certbot" \
  certbot/certbot renew --webroot -w /var/www/certbot --quiet

cd "$ROOT/deploy"
docker compose exec -T frontend nginx -s reload

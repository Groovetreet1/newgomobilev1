#!/usr/bin/env bash
# Sauvegarde horodatée de tout l'état de l'application.
# Usage : bash deploy/backup-storage.sh [dossier-de-destination]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST="${1:-$ROOT/backups}"
mkdir -p "$DEST"

STAMP="$(date +%Y%m%d_%H%M%S)"
ARCHIVE="$DEST/gomo-storage-$STAMP.tar.gz"

tar -czf "$ARCHIVE" -C "$ROOT/backend" storage
chmod 600 "$ARCHIVE"

echo "Sauvegarde créée : $ARCHIVE"
echo "Contenu : comptes, secret des tokens, clé API GoMobile, invitations, exports générés."

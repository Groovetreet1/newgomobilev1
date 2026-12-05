#!/usr/bin/env bash
# Run inside Oracle Cloud Shell after uploading:
#   oracle_og, users.json, auth_secret.key, gomobile_settings.json, invites.json
set -euo pipefail

HOST="84.8.223.228"
KEY="$HOME/oracle_og"
REPO="https://github.com/Groovetreet1/newgomobilev1.git"

chmod 600 "$KEY"

USER_NAME=""
for candidate in ubuntu opc; do
  if ssh -i "$KEY" -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
       -o ConnectTimeout=15 "$candidate@$HOST" 'echo SSH_OK' 2>/dev/null | grep -q SSH_OK; then
    USER_NAME="$candidate"
    break
  fi
done
if [ -z "$USER_NAME" ]; then
  echo "Impossible de se connecter en SSH avec ubuntu ou opc."
  exit 1
fi
echo "SSH OK avec l'utilisateur: $USER_NAME"

SSH="ssh -i $KEY -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=15 $USER_NAME@$HOST"
SCP="scp -i $KEY -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null"

echo "===> Installation Docker sur la VM"
$SSH 'sudo apt-get update -y && sudo apt-get install -y docker.io docker-compose-plugin git curl && sudo systemctl enable --now docker'

echo "===> Récupération du projet"
$SSH "mkdir -p ~/newgomobilev1/backend/storage && if [ ! -d ~/newgomobilev1/.git ]; then git clone $REPO ~/newgomobilev1; else cd ~/newgomobilev1 && git pull; fi"

echo "===> Copie de l'état local (comptes + clé API)"
for f in users.json auth_secret.key gomobile_settings.json invites.json; do
  [ -f "$HOME/$f" ] && $SCP "$HOME/$f" "$USER_NAME@$HOST:~/newgomobilev1/backend/storage/"
done

echo "===> Configuration .env"
$SSH "cat > ~/newgomobilev1/deploy/.env <<'EOF'
PRIMARY_ADMIN_EMAIL=abdellah.elmahfoudy@gomobile.ma
APP_BASE_URL=http://$HOST
ALLOW_PUBLIC_REGISTER=0
EOF"

echo "===> Lancement Docker"
$SSH 'cd ~/newgomobilev1 && bash deploy/setup-oracle.sh'

echo "===> Vérification finale"
$SSH 'curl -fsS http://127.0.0.1/api/health; echo; docker ps --format "{{.Names}} {{.Status}}"'
echo
echo "Application : http://$HOST"

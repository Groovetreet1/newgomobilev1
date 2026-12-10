# Déploiement production — Oracle Cloud

## Démarrage rapide

Une fois le projet cloné et les fichiers `backend/storage` restaurés (voir §3) :

```bash
cd newgomobilev1
bash deploy/setup-oracle.sh
```

Le script vérifie Docker, crée `deploy/.env` si besoin, lance le build puis
attend que `/api/health` réponde. Il affiche l'URL publique à la fin.

Sauvegarde de l'état : `bash deploy/backup-storage.sh` → archive horodatée dans `backups/`.

Après le premier démarrage (ou si l'instance a été arrêtée), nettoyer les anciennes
tâches cron du projet précédent :

```bash
bash ~/newgomobilev1/deploy/clean-old-crons.sh
```

Cela retire uniquement les lignes `/opt/og/...` et garde le renouvellement du
certificat de ce projet.

## 1. Préparer la VM

- Créer une instance **Ubuntu 22.04 / 24.04** (OCI Compute, shape libre).
- Ouvrir le port **80** dans la *Security List* du subnet (et 443 si HTTPS).
- Installer Docker + le plugin compose :

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-plugin git
sudo systemctl enable --now docker
```

Points Oracle Cloud :
- Utilisateur SSH par défaut : **ubuntu** (clé privée fournie lors de la création).
- Ouvrir le port **80** dans la *Security List* du subnet (Ingress Rules),
  puis vérifier `sudo ufw status` : si ufw est actif, `sudo ufw allow 80/tcp`.
- Réserver l'IP publique (*Reserved Public IP*) pour qu'elle ne change pas au reboot.
- Le port 443 n'est nécessaire que si vous terminez TLS sur la VM (voir §6).

## 2. Copier le projet

```bash
git clone https://github.com/Groovetreet1/newgomobilev1.git
cd newgomobilev1
```

## 3. Restaurer l'état des comptes (important)

Les fichiers d'authentification **ne sont pas dans GitHub** (volontairement).
Copier depuis la machine locale vers `backend/storage/` sur le serveur :

```bash
scp backend/storage/users.json       ubuntu@<IP>:/home/ubuntu/newgomobilev1/backend/storage/
scp backend/storage/auth_secret.key  ubuntu@<IP>:/home/ubuntu/newgomobilev1/backend/storage/
scp backend/storage/invites.json          ubuntu@<IP>:/home/ubuntu/newgomobilev1/backend/storage/   # si présent
scp backend/storage/gomobile_settings.json ubuntu@<IP>:/home/ubuntu/newgomobilev1/backend/storage/   # clé API
```

Sans `auth_secret.key`, les tokens déjà émis dans les navigateurs deviennent invalides.
Sans `users.json`, l'administrateur et les comptes invités disparaissent.
Sans `gomobile_settings.json`, la clé API configurée dans l'administration est perdue.

Astuce : depuis la machine locale, `bash deploy/backup-storage.sh` crée une
archive de tout le dossier `backend/storage` prête à être `scp`-ée.

## 4. Configuration

```bash
cd deploy
cp .env.example .env
nano .env
```

Recommandé en production :

```
PRIMARY_ADMIN_EMAIL=abdellah.elmahfoudy@gomobile.ma
APP_BASE_URL=https://go.occasionetgarantie.store
ALLOW_PUBLIC_REGISTER=0
```

`APP_BASE_URL` sert à générer les liens d'invitation absolus envoyés par e-mail.
L'envoi SMTP est optionnel : sans `SMTP_HOST`, copiez le lien depuis l'onglet Administration.

## 5. Lancer

Toujours depuis `deploy/` :

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

Attendre que les deux services soient `healthy`, puis ouvrir :

```
http://<IP-publique>
```

Vérification API : `http://<IP-publique>/api/health` → `{"ok":true,...}`

Certificat TLS (déjà en place pour `go.occasionetgarantie.store`) :

```bash
# Obtention / renouvellement (arrêter le frontend pendant la validation HTTP-01)
cd ~/newgomobilev1/deploy
docker compose stop frontend
mkdir -p ~/newgomobilev1/certs/www
docker run --rm -p 80:80 -v ~/newgomobilev1/certs:/etc/letsencrypt \
  certbot/certbot certonly --standalone -d go.occasionetgarantie.store \
  --register-unsafely-without-email --agree-tos --non-interactive
sudo chown -R $USER:$USER ~/newgomobilev1/certs
docker compose up -d --force-recreate frontend
```

Les certificats sont montés en lecture seule dans nginx (`../certs`) et le port
443 est déjà ouvert dans la *Default Security List for og-vcn*.

## 6. HTTPS (recommandé)

Option A — Load Balancer OCI avec certificat TLS qui renvoie vers le port 80 du VM.

Option B — nginx local sur le serveur, devant Docker :

```bash
sudo apt install -y nginx certbot python3-certbot-nginx
sudo sed -i 's/80:80/127.0.0.1:8080:80/' deploy/docker-compose.yml
sudo certbot --nginx -d votre-domaine.ma
```

Puis configurer nginx de l'hôte pour proxy vers `http://127.0.0.1:8080` et renseigner
`APP_BASE_URL=https://votre-domaine.ma` dans `deploy/.env`.

## 7. Mises à jour

```bash
cd ~/newgomobilev1
git pull
cd deploy
docker compose up -d --build
```

Les données de `backend/storage` sont conservées (volume monté dans le conteneur backend).

## 8. Sauvegardes

Sauvegarder régulièrement **tout** le dossier `backend/storage` :
comptes, secret de signature des tokens, invitations, clé API GoMobile
(`gomobile_settings.json`) et fichiers générés.

## Dépannage

| Symptôme | Solution |
|---|---|
| `401 Authentification requise` partout | Le token local est lié à l'ancien `auth_secret.key` : recopier le fichier puis se reconnecter. |
| Page blanche | Vider le cache du navigateur ; vérifier `docker compose logs frontend`. |
| `/api/health` inaccessible | Vérifier la Security List (port 80) et `docker compose ps`. |
| Invitation avec lien `localhost` | Renseigner `APP_BASE_URL` dans `deploy/.env` puis `docker compose up -d backend`. |
| Erreur 413 à l'upload | `client_max_body_size` est à 120M dans `deploy/nginx.conf`. |

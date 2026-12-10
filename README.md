# GoMobile Studio

Nouvelle interface **React** pour la suite d'outils téléphonie / marketing, en remplacement de l'interface Streamlit.

La logique métier d'origine (`backend/core/gomobile.py` et `gomobile_api.py`) est **utilisée telle quelle, sans modification** : le serveur FastAPI charge uniquement les fonctions pures et n'exécute jamais le routeur Streamlit.

## Architecture

```
gomo-studio/
├── backend/
│   ├── core/            # gomobile.py + gomobile_api.py (copie intacte)
│   ├── app/
│   │   ├── loader.py    # charge gomobile.py sans Streamlit
│   │   └── main.py      # API REST (FastAPI)
│   ├── storage/         # fichiers générés (téléchargements)
│   └── requirements.txt
├── frontend/            # React + Vite + Framer Motion
└── deploy/              # Docker / nginx pour Oracle Cloud
```

## Lancement local

Terminal 1 — backend :

```bash
cd backend
python -m venv .venv
# Windows
.venv\Scripts\activate
# Linux / macOS
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Terminal 2 — frontend :

```bash
cd frontend
npm install
npm run dev
```

Ouvrir **http://localhost:5173**. La documentation interactive de l'API est sur **http://localhost:8000/docs**.

Des fichiers de démonstration sont fournis dans `samples/` pour essayer chaque outil rapidement.

## Thèmes

Deux thèmes sont disponibles via le sélecteur en haut à droite de l'interface :

- **Ivoire** (fond blanc cassé, textes noirs, descriptions grises, boutons orange) — **thème par défaut** ;
- **Sombre** (thème d'origine, bleu/violet sur fond sombre).

Le choix est conservé dans `localStorage` (`gomo-studio-theme`) et appliqué avant
le premier rendu React. Aucune reconnection n'est nécessaire pour changer de thème.

## Outils exposés

| Outil | Endpoint | Description |
|---|---|---|
| EQDOM Marketing | `POST /api/eqdom/process` | Normalisation / déduplication Excel multi-feuilles, stats, global + ZIP |
| AVT → APT | `POST /api/boa/clean` | Nettoyage fichiers AVT, valides/invalides, exports XLSX + ZIP |
| Pipeline AVT → Campagnes | `POST /api/campaigns/prepare-from-boa` | Les listes valides issues du nettoyage sont réutilisées directement dans l'automatisation, sans nouveau téléversement |
| Traitement Agence | `POST /api/agency/process` | RMA (15 colonnes) / CAT / SAHAM / MAMDA / MAMDA API, options complètes, ZIP, rapport après traitement |
| Analyse Agence | `POST /api/agency/analyze` | Double code, codes détectés, colonnes manquantes, qualité police/dates, mapping |
| Mapping agences | `/api/agency/mapping*` | Consultation, édition, import, export, reset des mappings (agences + codes ancien→nouveau) |
| Génération N° police | `POST /api/agency/generate-police` | `code_base + MM + AAAA + 00001…` |
| Campagnes GoMobile | `/api/campaigns/*` | Test API, catalogue, préparation multi-listes, doublons, options avancées, lancement multi-campagnes, rapport CSV, mode admin |
| IN_REPORT / IN_SVI | `POST /api/boa/report` | Mode simple (1 campagne), debug colonnes DTMF |
| IN_REPORT / IN_SVI batch | `POST /api/boa/report/batch` | Multi-campagnes appariées par préfixe, ZIP global, tableau récap DTMF, aperçus |
| Génération admin BOA | `POST /api/campaigns/boa-delivery` | Route `client-deliveries/boa` du dashboard admin GoMobile |
| Batch via API GoMobile | `POST /api/boa/report/batch` (`callSource=api`) | Résolution des campagnes par nom/prefix + appels via `fetch_calls_export_records` |
| Batch via dashboard admin | `POST /api/boa/report/batch` (`callSource=admin`) | Génération IN par campagne via la session admin, ZIP multi-batch |
| Opérations API complètes | `POST /api/campaigns/api-operation` | `me`, `get_audience`, `find_audience_by_name`, `list_campaigns`, `find_campaign_by_name`, `get_campaign`, `list_calls`, `create_calls_export`, `get_calls_export`, `fetch_calls_export_records`, `disconnect` |
| Helpers métier | `POST /api/agency/utility` | Appel contrôlé de toutes les fonctions pures restantes de `gomobile.py` |
| Clé API persistante | `/api/gomobile/config*` | Enregistrement admin de la clé API GoMobile, réutilisée automatiquement par tous les outils ; suppression de la clé → onglet Campagnes masqué |

> La clé API GoMobile est transmise par la requête et n'est jamais persistée sur le disque.

## Comptes, rôles et invitations

Un **seul compte administrateur permanent** est reconnu : `abdellah.elmahfoudy@gomobile.ma`
(modifiable avec la variable `PRIMARY_ADMIN_EMAIL`). Son rôle est calculé depuis
cette adresse et ne peut être retiré ni transféré à un autre compte — même si un
fichier `users.json` bricolé contient `"role": "admin"` ailleurs. Lui seul voit
l'onglet **Administration**. Ce compte et son mot de passe sont conservés dans
`backend/storage/users.json` : **gardez ce fichier lors de la migration vers Oracle Cloud**.

L'onglet **Administration** permet de :

- lister les comptes ;
- créer une invitation (e-mail, nom, expiration) et obtenir un lien
  `/invite/<token>` à transmettre ;
- envoyer le lien par e-mail si SMTP est configuré ;
- révoquer une invitation.

L'invité ouvre le lien, vérifie l'adresse e-mail, choisit son mot de passe et
accède directement à l'application. Une invitation à la fois acceptée, révoquée
ou expirée ne peut plus être utilisée.

L'onglet **Administration** contient aussi la **clé API GoMobile** : une fois
enregistrée dans `backend/storage/gomobile_settings.json`, elle est réutilisée
automatiquement par les campagnes, le batch IN_REPORT/IN_SVI et tous les appels
API — plus besoin de la ressaisir. Si l'administrateur la supprime, l'onglet
**Campagnes GoMobile** disparaît de l'interface. Ce fichier fait partie de la
sauvegarde `backend/storage` (droits 0600, exclu de git).

Variables d'environnement du backend (voir `deploy/docker-compose.yml`) :

| Variable | Rôle |
|---|---|
| `PRIMARY_ADMIN_EMAIL` | Adresse du compte administrateur principal (défaut `abdellah.elmahfoudy@gomobile.ma`). |
| `APP_BASE_URL` | URL publique du frontend utilisée dans le lien envoyé par e-mail (ex. `https://studio.gomobile.ma`). Sinon l'origine de la requête est utilisée. |
| `ALLOW_PUBLIC_REGISTER` | `0` pour fermer l'auto-inscription et n'autoriser que les invitations (défaut `1`). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_TLS` | Configuration SMTP optionnelle pour l'envoi automatique des invitations. |

## Déploiement Render (recommandé)

Le dépôt contient un blueprint **`render.yaml`** : un seul service Docker qui sert
le frontend React via nginx et l'API FastAPI en local sur `127.0.0.1:8000`.

1. Créer un compte Render, puis **New → Blueprint** et sélectionner ce dépôt.
2. Choisir le plan **Starter** (le disque persistant n'est pas disponible en Free).
3. Le disque `gomo-storage` est monté sur `/app/backend/storage`.
4. Renseigner `APP_BASE_URL` avec l'URL réelle du service (par défaut
   `https://gomobile-studio.onrender.com`) puis redéployer.
5. **Restaurer l'état local** dans le disque persistant via Render Shell :
   `users.json`, `auth_secret.key`, `gomobile_settings.json`, `invites.json`.
   Sans `auth_secret.key`, les tokens existants deviennent invalides ; sans
   `gomobile_settings.json`, la clé API GoMobile est perdue.
6. Vérifier `https://<service>.onrender.com/api/health`.

Notes : les services gratuits Render s'endorment après inactivité (démarrage à
froid). Le plan Starter + disque 1 Go évite cela et conserve les comptes.

## Déploiement Oracle Cloud (VM Compute)

1. Créer une instance **Oracle Linux / Ubuntu** (OCI Compute), ouvrir le port **80** dans la *Security List* du subnet.
2. Installer Docker + compose plugin, puis copier ce dossier sur l'instance.
3. Depuis la racine du projet :

```bash
cd deploy
docker compose up -d --build
```

4. Ouvrir `http://<IP-publique>`. nginx sert le frontend et reverse-proxie `/api` et `/files` vers le backend.

Pour HTTPS, placer un certificat (Let's Encrypt) devant nginx ou derrière un Load Balancer OCI.

Variables utiles : augmenter `client_max_body_size` dans `deploy/nginx.conf` pour de gros fichiers, et monter un volume persistant sur `backend/storage` pour conserver les exports.

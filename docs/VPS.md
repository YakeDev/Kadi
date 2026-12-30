# Kadi sur le VPS (Coolify)

Même installation que Megalito'ss : Coolify lit `docker-compose.yml` à la racine et lance cinq conteneurs dans leur propre réseau. Aucun port n'est publié : seul le proxy de Coolify est exposé, en HTTPS.

| Service | Rôle |
|---|---|
| `web` | le site (nginx), qui transmet `/api` à l'API |
| `api` | l'API ; applique les migrations au démarrage |
| `rest` | PostgREST, interface interne entre l'API et la base |
| `db` | PostgreSQL 16, données dans le volume `kadi-db` |
| `backup` | copie quotidienne de la base et des logos, conservée 14 jours |

## 1. Préparer

1. Chez le registrar, un enregistrement `A` du sous-domaine choisi vers l'IPv4 du VPS.
2. Sur le VPS : `sudo mkdir -p /var/backups/kadi && sudo chmod 700 /var/backups/kadi`.
3. Coolify → nouveau projet « Kadi » → dépôt `YakeDev/Kadi` → **Build Pack : Docker Compose**, emplacement `/docker-compose.yml`.
4. **Auto deploy : manuel.**

## 2. Domaine et variables

Sur le service `web`, saisir `https://<ton-domaine>:80` (le `:80` indique le port du conteneur). Les autres services n'ont pas de domaine.

Coolify génère les variables `SERVICE_PASSWORD_*`. **Ne pas les modifier après le premier déploiement** : celle de PostgreSQL est fixée à la création de la base. À saisir :

| Variable | Valeur |
|---|---|
| `BACKUP_DIR` | `/var/backups/kadi` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | ton serveur d'envoi |
| `OPENAI_ENABLED`, `OPENAI_API_KEY` | facultatif |

**Sans SMTP, personne ne peut confirmer un nouveau compte ni réinitialiser un mot de passe.** Les comptes repris de Supabase restent utilisables.

## 3. Reprendre les données de Supabase

À faire **avant de créer un compte** sur la nouvelle installation : l'import refuse une base qui contient déjà des données. Supabase est seulement lu.

1. Ne plus rien saisir dans l'ancienne application.
2. Dans Supabase, copier la chaîne de connexion directe (**Connect**) et la clé `service_role`.
3. Déployer, puis, sur le VPS, dans le terminal du conteneur `api` (Coolify → Terminal) :

```bash
read -rs SOURCE_DATABASE_URL && export SOURCE_DATABASE_URL        # coller la chaîne
export SUPABASE_URL=https://<projet>.supabase.co
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
export SUPABASE_LOGO_BUCKET=company-logos                          # nom réel du bucket
node scripts/import-supabase.js
```

La saisie avec `read -rs` évite de laisser les secrets dans l'historique. La connexion directe de Supabase passe en IPv6 : si le VPS n'y arrive pas, utiliser la chaîne « Session pooler ».

4. Vérifier : nombre de factures affiché, connexion avec ton mot de passe habituel, un PDF, le logo.

## 4. Sauvegardes et restauration

Fichiers `kadi-AAAAMMJJ-HHMM.dump` (base) et `kadi-files-….tar.gz` (logos) dans `BACKUP_DIR`. Ils restent sur le VPS : **en copier un exemplaire ailleurs**, chiffré (par exemple `rclone` avec un remote chiffré), sinon une panne du disque emporte tout.

Essai de restauration sans toucher aux données, depuis le conteneur `backup` :

```bash
createdb essai && pg_restore -d essai /backups/<fichier>.dump
psql -d essai -c 'select count(*) from invoices'
dropdb essai
```

Restauration réelle (remplace tout) : arrêter `api` et `rest`, puis `pg_restore --clean --if-exists --single-transaction -d kadi /backups/<fichier>.dump`, redémarrer.

## 5. Application Android

Mettre le domaine dans `frontend/.env.android` (`VITE_BACKEND_URL`), reconstruire l'APK. Il faudra se reconnecter.

## 6. Vérifier, puis éteindre l'ancien

`https://<ton-domaine>/api/health` répond ; connexion ; émission d'une facture ; PDF ; email reçu. Ensuite seulement : supprimer les services Render et Vercel, puis mettre le projet Supabase en pause et le garder quelques semaines avant suppression.

## Administrer la plateforme

Le rôle super administrateur se donne en base (conteneur `db`) : voir [platform-admin.md](platform-admin.md).

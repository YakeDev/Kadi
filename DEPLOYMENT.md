# Déploiement de Kadi

Frontend sur Vercel, API sur Render, base, authentification et stockage sur Supabase. Toujours répéter la procédure sur un **environnement de test** avant la production.

## 1. Avant de commencer

- Faire une sauvegarde de la base **et vérifier qu’elle se restaure**.
- Exporter le schéma actuel et la liste des migrations déjà appliquées.
- Voir [SUPABASE.md](SUPABASE.md) pour le cas d’un projet existant.

## 2. Migrations, dans cet ordre

| Fichier (`supabase/migrations/`) | Contenu |
|---|---|
| `20261022064406_initial_schema` | schéma initial (projet vide uniquement) |
| `20261022064416_production_hardening` | protections et immutabilité |
| `20261024234736_partial_payments` | versements |
| `20261025045018_invoice_discounts` | remises |
| `20261025074053_quotes_conversion` | devis |
| `20261025085402_client_identifiers` | identifiants clients |
| `20261025111428_platform_admin` | administration |
| `20261030180000_invoice_pdf_templates` | modèles PDF |
| `20261230090000_companies_and_teams` | entreprises, rôles, invitations |
| `20261230100000_numbering_history_credit_notes` | numérotation, historique, avoirs |
| `20261230110000_individuals` | particuliers |

Les trois dernières vont avec la version actuelle du serveur et du site. La migration `companies_and_teams` recopie l’identité de chaque entreprise depuis le profil le plus ancien : **contrôler ensuite** les entreprises sans profil et les comptes sans entreprise.

```sql
select t.id, t.name from tenants t left join memberships m on m.tenant_id = t.id where m.user_id is null;
select id, email from profiles where tenant_id is null;
```

La migration de numérotation renomme les brouillons `FAC-…` en `BRO-…` ; les numéros déjà émis ne changent pas.

## 3. API (Render)

Répertoire `backend`, installation `npm ci --omit=dev`, démarrage `npm start`, Node 22. Variables : voir `backend/.env.example`. Obligatoires en production : clés Supabase, `ALLOWED_ORIGINS`, `APP_URL`, `TRUST_PROXY` adapté au proxy réel. Pour les emails (confirmation, invitations, factures) : `RESEND_API_KEY` + `MAIL_FROM`, ou les variables SMTP, avec SPF, DKIM et DMARC sur le domaine.

## 4. Site (Vercel)

Répertoire `frontend`, build `npm run build`, sortie `dist`. Variables : voir `frontend/.env.example`.

## 5. Vérifications après mise en ligne

Avec deux comptes et deux entreprises réels : `/api/health` ; isolation entre entreprises ; invitation puis acceptation ; rôle lecture seule ; émission (numéro `FAC-année-0001`) ; versement et reçu ; avoir ; envoi par email ; export CSV ; logo visible par un collègue ; anciennes factures inchangées.

## Retour en arrière

Les migrations sont additives mais la numérotation et les rôles ne se « défont » pas proprement : en cas de problème, restaurer la sauvegarde et redéployer la version précédente.

# KADI

Application de facturation multi-entreprise : React/Vite, API Express, Supabase Auth/Postgres/Storage, PDF et préparation optionnelle de brouillons par IA.

## Développement

Utiliser Node.js 22 LTS (`.nvmrc`, version minimale 22.13). Les clés service role, SMTP et OpenAI restent exclusivement sur le serveur.

```bash
cd backend
cp .env.example .env
npm ci
npm run dev
```

Dans un autre terminal :

```bash
cd frontend
cp .env.example .env.local
npm ci
npm run dev
```

Renseigner les valeurs du **projet de test** avant démarrage. `dotenv` charge `backend/.env` ; Vite charge `frontend/.env.local`. Aligner les variables du bucket logo sur les deux services. La préparation IA est facultative et désactivable ; la facturation manuelle ne dépend pas d’une clé IA.

## Vérifications

```bash
npm --prefix backend ci
npm --prefix backend test
npm --prefix frontend ci
npm --prefix frontend run lint
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix backend audit --omit=dev --audit-level=moderate
npm --prefix frontend audit --omit=dev --audit-level=moderate
```

Les tests backend combinent Vitest, des requêtes HTTP de test, le vrai SDK Supabase sur un transport simulé, PostgreSQL local via PGlite et l’analyse des PDF produits. Ils n’utilisent aucune donnée ni clé de production. Les tests frontend couvrent sessions, récupération du mot de passe, logos privés et devise. GitHub Actions exécute ces contrôles sans secrets de production.

## Ce que fait l’application

- **Plusieurs entreprises par compte**, avec les rôles propriétaire, gestionnaire et lecture seule, et des invitations par email. Particuliers, indépendants et entreprises peuvent émettre ; un client peut être une personne.
- **Devis et factures** en USD ou CDF, sans conversion. Taxe et remises facultatives, calculées en centimes côté serveur.
- **Numérotation continue** par entreprise et par année (`FAC-2026-0001`, `DEV-…`, `AV-…`), attribuée à l’émission.
- **Document émis immuable** : coordonnées et logo archivés. Une erreur se corrige par un avoir, jamais par suppression.
- **Versements** dans un journal (annulation motivée, reçu PDF), envoi et rappel par email, exports et imports CSV.

Les documents produits **ne sont pas des factures normalisées DGI** : aucune homologation n’a été obtenue.

## Isolation

Le navigateur n’écrit jamais dans les tables métier. L’API vérifie à chaque requête l’appartenance à l’entreprise demandée (en-tête `X-Kadi-Tenant`) et le rôle ; la base applique en plus la sécurité par ligne.

## Mise en service

Suivre [DEPLOYMENT.md](DEPLOYMENT.md). Les migrations SQL doivent être appliquées **avant** de démarrer le serveur correspondant. Voir aussi [ARCHITECTURE.md](ARCHITECTURE.md), [API.md](API.md), [SUPABASE.md](SUPABASE.md) et [ROADMAP.md](ROADMAP.md).

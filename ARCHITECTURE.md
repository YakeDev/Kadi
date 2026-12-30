# Architecture

```
frontend/   React + Vite + Tailwind ; même code pour le web et le pilote Android (Capacitor)
backend/    API Express : seule autorisée à écrire les données métier
supabase/   migrations SQL : tables, sécurité par ligne, fonctions et déclencheurs
```

## Comptes et entreprises

- `tenants` : une entreprise (ou un particulier, `account_type`) et son identité.
- `memberships` : compte + entreprise + rôle (`owner`, `manager`, `viewer`).
- `invitations` : adresse invitée, rôle, expiration à 14 jours ; acceptée uniquement par cette adresse confirmée.
- `profiles` : conservé pour compatibilité ; ses colonnes d’identité ne sont plus lues.

Chaque requête passe par `middleware/requireAuth.js` : jeton vérifié, entreprise choisie parmi les appartenances du compte, lecture seule bloquée pour les écritures.

## Documents

- Brouillon : numéro provisoire `BRO-…`, modifiable, supprimable.
- Émission : la base attribue `FAC-année-n`, le serveur fige client, émetteur et logo (`client_snapshot`, `issuer_snapshot`).
- Versements : journal `invoice_payments` ; le statut est calculé par déclencheur.
- Annulation : colonnes d’avoir sur la facture (`AV-année-n`), uniquement sans versement actif.

Les règles qui protègent l’argent et l’historique sont appliquées **dans la base** (déclencheurs `guard_kadi_*`, fonctions `*_kadi_*`), pas seulement dans l’API.

## Tests

Vitest (HTTP avec doubles), `node --test` sur les fichiers `.mjs` (PostgreSQL réel via PGlite avec toutes les migrations, et lecture des PDF produits), Vitest + Testing Library pour les écrans.

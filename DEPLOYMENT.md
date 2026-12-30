# Déploiement de Kadi

Tout tourne sur un VPS : site, API, PostgreSQL, fichiers et sauvegardes. La marche à suivre, la reprise des données depuis Supabase et la restauration sont dans [docs/VPS.md](docs/VPS.md).

## Migrations

Les fichiers de `database/migrations/` sont appliqués **automatiquement** au démarrage de l'API (`scripts/migrate.js`), dans l'ordre et une seule fois chacun. `database/bootstrap.sql` crée auparavant les rôles et les tables de comptes.

Avant une mise à jour : faire une sauvegarde. Les migrations ne se « défont » pas : en cas de problème, restaurer la sauvegarde et redéployer la version précédente.

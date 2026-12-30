# API.md – Documentation des endpoints REST de KADI

Ce document décrit toutes les **routes API REST** exposées par le backend de KADI.  
Chaque requête doit être accompagnée d’un **token Bearer** (délivré par l’API à la connexion) afin de garantir l’isolation multi‑tenant.

---

## Authentification

Toute l’authentification passe par l’API.

| Route | Rôle |
|---|---|
| `POST /api/auth/login` `{email, password}` | ouvre une session `{access_token, refresh_token, expires_at, user}` |
| `POST /api/auth/refresh` `{refresh_token}` | renouvelle la session |
| `POST /api/auth/logout` | ferme la session |
| `POST /api/auth/verify` `{token}` | confirme l’email depuis le lien reçu et ouvre une session |
| `POST /api/auth/password/reset` `{token, password}` | nouveau mot de passe depuis le lien reçu ; ferme les autres sessions |
| `POST /api/auth/logo` `{data, filename}` | envoi d’un logo (PNG, JPEG, WebP, 1 Mo) |
| `GET /api/files/…` | lecture d’un fichier par lien signé |

### `POST /api/auth/signup`
Inscription d’un nouvel utilisateur (email + mot de passe) et création du profil entreprise.

**Body JSON :**
```json
{
  "email": "user@exemple.com",
  "password": "123456",
  "company": "Nom de l'entreprise",
  "manager_name": "Responsable",
  "logo_file": "data:image/png;base64,...",
  "logo_filename": "logo.png"
}
```

**Réponse :**
```json
{
  "user": {"id": "uuid", "email": "user@exemple.com"},
  "profile": {"company": "Nom de l'entreprise"},
  "emailConfirmationRequired": true,
  "emailVerificationSent": true,
  "logoUploaded": true,
  "message": "Compte créé. Un email de confirmation vous a été envoyé."
}
```

---

### `POST /api/auth/login`
Connexion.

**Body JSON :**
```json
{
  "email": "user@exemple.com",
  "password": "123456"
}
```

**Réponse :**
```json
{
  "session": {
    "access_token": "jwt-token",
    "user": {"id": "uuid", "email": "user@exemple.com"}
  }
}
```

---

### `POST /api/auth/logout`
Déconnexion. Répond `204 No Content`.

---

### `POST /api/auth/resend-verification`
Renvoie un email de confirmation si le compte n’est pas encore validé (idempotent).  
La réponse ne renvoie jamais de lien de confirmation.

**Body JSON :**
```json
{
  "email": "user@exemple.com"
}
```

**Réponse :**
```json
{
  "emailVerificationSent": true,
  "message": "Un nouvel email de confirmation vous a été envoyé."
}
```

---

### `POST /api/auth/password/forgot`
Déclenche l’envoi d’un email sécurisé pour réinitialiser le mot de passe.

**Body JSON :**
```json
{
  "email": "user@exemple.com"
}
```

**Réponse :**
```json
{
  "resetEmailSent": true,
  "message": "Un email de réinitialisation vient de vous être envoyé."
}
```

---

### `POST /api/auth/profile`
Seuls `company`, `tagline`, `logo_url`, `manager_name`, `address`, `city`, `state`, `national_id`, `rccm`, `nif`, `phone`, `website` sont acceptés.
Le champ `logo_url`, lorsqu'il est envoyé, doit être le chemin d’un fichier envoyé par l'utilisateur connecté, jamais une URL externe.
Création ou mise à jour du profil d’entreprise associé à l’utilisateur connecté.

**Body JSON :**
```json
{
  "company": "Nom de l'entreprise",
  "manager_name": "Responsable",
  "address": "Lubumbashi, RDC"
}
```

**Réponse :**
```json
{"message": "Profil mis à jour"}
```

---

## Clients

### `GET /api/clients`
Retourne la liste des clients du tenant connecté.

**Headers :** `Authorization: Bearer <token>`

**Réponse :**
```json
[
  {
    "id": "uuid",
    "company_name": "Alpha SARL",
    "contact_name": "Jean Dupont",
    "email": "jean@alpha.com"
  }
]
```

---

### `POST /api/clients`
Ajoute un client.

Seuls les champs `company_name`, `contact_name`, `email`, `phone`, `address` sont acceptés.  
Les champs système comme `tenant_id`, `id`, `created_at` sont rejetés.

**Body JSON :**
```json
{
  "company_name": "Alpha SARL",
  "contact_name": "Jean Dupont",
  "email": "jean@alpha.com",
  "phone": "+243...",
  "address": "Lubumbashi, RDC"
}
```

**Réponse :**
```json
{"message": "Client ajouté avec succès"}
```

---

### `PATCH /api/clients/:id`
Met à jour les informations d’un client.

Seuls les champs `company_name`, `contact_name`, `email`, `phone`, `address` sont acceptés.

**Body JSON :**
```json
{"phone": "+24390000000"}
```

**Réponse :**
```json
{"message": "Client mis à jour"}
```

---

### `DELETE /api/clients/:id`
Supprime un client par ID.

**Réponse :**
```json
{"message": "Client supprimé"}
```

---

## Produits

### `GET /api/products`
Liste tous les produits du tenant connecté.

### `POST /api/products`
Ajoute un nouveau produit ou service.
```json
{
  "name": "Consultation",
  "description": "Service de conseil",
  "unit_price": 50,
  "currency": "USD"
}
```

### `PATCH /api/products/:id`
Modifie un produit existant.

### `DELETE /api/products/:id`
Supprime un produit.

**Réponse standard :**
```json
{"message": "Produit mis à jour/supprimé avec succès"}
```

---

## Factures

### `GET /api/invoices`
Retourne toutes les factures du tenant.

### `GET /api/invoices/:id`
Retourne une facture spécifique.

### `POST /api/invoices`
Crée une nouvelle facture manuellement.

Seuls les champs `client_id`, `issue_date`, `due_date`, `status`, `notes`, `items`, `currency` sont acceptés.  
`invoice_number`, `subtotal_amount`, `total_amount` et `tenant_id` sont générés ou calculés côté serveur.

**Body JSON :**
```json
{
  "client_id": "uuid",
  "items": [
    {"name": "Produit A", "quantity": 2, "unit_price": 15},
    {"name": "Produit B", "quantity": 1, "unit_price": 30}
  ],
  "currency": "USD",
  "notes": "Merci pour votre confiance."
}
```

**Réponse :**
```json
{"message": "Facture créée", "invoice_number": "FAC-20260316-1A2B3C4D"}
```

---

### `PATCH /api/invoices/:id`
Met à jour une facture existante (statut, notes, items…).

Les champs système `invoice_number`, `subtotal_amount`, `total_amount`, `tenant_id`, `id` sont rejetés.

### `DELETE /api/invoices/:id`
Supprime une facture.

### `GET /api/invoices/pdf/:id`
Génère et télécharge le PDF d’une facture.

---

### `GET /api/invoices/summary`
Retourne les indicateurs et jeux de données nécessaires au tableau de bord.

Paramètres de requête :

- `period` (optionnel) : `day` | `month` | `year` (défaut `month`).
- `start` / `end` (optionnels) : bornes personnalisées au format `YYYY-MM-DD`.

**Réponse exemple :**
```json
{
  "totals": {
    "revenue": 12850.5,
    "outstanding": 2350,
    "totalAmount": 15640.5,
    "invoiceCount": 18,
    "draftCount": 2,
    "averagePaymentDelay": 4.2
  },
  "charts": {
    "revenue": [
      { "label": "2024-10-01", "total": 2400 },
      { "label": "2024-10-02", "total": 1800 }
    ],
    "topClients": [
      { "clientId": "uuid-1", "company": "Alpha SARL", "total": 6500 }
    ],
    "topProducts": [
      { "label": "Maintenance serveur", "total": 3200, "quantity": 4 }
    ]
  },
  "meta": {
    "period": "month",
    "startDate": "2024-10-01T00:00:00.000Z",
    "endDate": "2024-10-31T23:59:59.999Z"
  }
}
```

---

## Intelligence Artificielle

### `POST /api/ai/facture`
Génère automatiquement une facture à partir d’un texte libre.

Cette route attend le champ `texte`, applique une limite de taille côté serveur et peut être soumise à un rate limit.

**Body JSON :**
```json
{
  "texte": "Créer une facture pour Kivu Coffee : 3 sacs de café à 25 USD et 1 machine à 100 USD"
}
```

**Réponse :**
```json
{
  "client_id": null,
  "issue_date": null,
  "due_date": null,
  "status": "draft",
  "notes": "",
  "items": [
    {"description": "Sac de café", "quantity": 3, "unitPrice": 25, "currency": "USD"},
    {"description": "Machine", "quantity": 1, "unitPrice": 100, "currency": "USD"}
  ],
  "currency": "USD"
}
```

---

## Health Check

### `GET /api/health`
Permet de vérifier l’état du backend.

**Réponse :**
```json
{"status": "ok", "uptime": 12345}
```

---

## Statuts d’erreur

| Code | Signification                |
|------|------------------------------|
| 400  | Requête invalide             |
| 401  | Token manquant ou invalide   |
| 403  | Accès non autorisé           |
| 404  | Ressource non trouvée        |
| 500  | Erreur interne du serveur    |

---

**Auteur :** Eric Kay (@EricayStudio)  
**Dernière mise à jour :** Octobre 2025

---

## Entreprises, équipes et données

Toutes les routes métier acceptent l’en-tête `X-Kadi-Tenant` pour choisir l’entreprise active (à défaut, la plus ancienne). Un membre en lecture seule reçoit `403` sur les écritures.

| Route | Rôle | Effet |
|---|---|---|
| `GET /api/companies` · `POST /api/companies` | compte | lister, créer une entreprise |
| `GET /api/companies/members` | membre | équipe (invitations visibles du propriétaire) |
| `PATCH/DELETE /api/companies/members/:userId` | propriétaire (ou soi-même pour quitter) | rôle, retrait |
| `POST/DELETE /api/companies/invitations` | propriétaire | inviter, annuler |
| `GET /api/companies/invitations/mine` · `POST …/:id/accept` | compte confirmé | rejoindre |
| `POST /api/invoices/:id/cancel` `{reason}` | gestionnaire | annuler par avoir |
| `POST /api/invoices/:id/duplicate` | gestionnaire | nouveau brouillon |
| `POST /api/invoices/:id/send` `{kind: "invoice"\|"reminder"}` | gestionnaire | email avec PDF |
| `GET /api/invoices/pdf/:id?document=credit-note` | membre | PDF de l’avoir |
| `GET /api/invoices/:id/payments/:paymentId/receipt` | membre | reçu PDF |
| `DELETE /api/quotes/:id` | gestionnaire | supprimer un devis non converti |
| `GET /api/data/export/{invoices,payments,clients}.csv` | membre | export (`?client_id=` pour un relevé) |
| `POST /api/data/import/{clients,products}` `{csv}` | gestionnaire | import (500 lignes, tout ou rien) |
| `GET /api/data/account` · `POST /api/data/account/delete` `{password}` | compte | export complet, suppression |

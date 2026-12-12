# À Table — Menus de la semaine (Mobile-First + Supabase)

Application web **mobile-exclusive** pour gérer à deux (ou en foyer) les menus de la semaine, un livre de recettes partagé et une liste de courses avec autocomplétion.

## Fonctionnalités

- **Architecture Supabase + Google OAuth** : authentification Google, foyers multi-utilisateurs, invitations par e-mail (acceptation automatique à la première connexion Google via trigger SQL), isolation stricte par foyer via Row-Level Security (RLS).
- **Mode Démo instantané** : sans variables Supabase configurées, l'application fonctionne intégralement en local (`localStorage`) avec données de démonstration réalistes et simulateur de comptes/invitations.
- **Calendrier (Semaines ISO 8601)** :
  - Affichage par défaut sur la semaine en cours.
  - Navigation par **swipe horizontal** (tactile & souris) ou flèches de **-4 semaines** (archive) à **+2 semaines** (prévision).
  - Purge automatique au-delà de 4 semaines (côté client et via `prune_old_meal_plans()` côté Postgres).
  - Ajout d'une recette en cliquant sur un jour, déplacement vers un autre jour/semaine/créneau, suppression avec annulation (Undo), envoi des ingrédients de la semaine vers les courses.
- **Livre de recettes du foyer** :
  - Recherche instantanée (titre, description, ingrédients) et filtrage par tags personnalisables (ajout/suppression de tags).
  - Fiche recette complète : adaptation dynamique des quantités selon le nombre de personnes (par rapport au nombre de base défini dans Supabase), **note par foyer (1–5 étoiles)**, édition complète et création de recettes.
- **Liste de courses** :
  - Ajout rapide avec **autocomplétion** basée sur l'historique des articles précédemment ajoutés par le foyer.

## Lancer en local

```bash
npm install
npm run dev
```

## Connecter Supabase + Google Auth

1. Créez un projet sur [Supabase](https://supabase.com).
2. Dans **SQL Editor**, exécutez le fichier `supabase/schema.sql`.
3. Dans **Authentication → Providers → Google**, activez Google OAuth et renseignez vos identifiants Google Cloud.
4. Copiez `.env.example` vers `.env` et renseignez :

```env
VITE_SUPABASE_URL=https://votre-projet.supabase.co
VITE_SUPABASE_ANON_KEY=votre-cle-anon
```

5. *(Optionnel)* Pour la purge automatique serveur des menus de plus de 4 semaines, activez `pg_cron` dans Supabase et planifiez `SELECT public.prune_old_meal_plans();` chaque lundi.

## Build production

```bash
npm run build
```

## Accès Muse API (Cookbook)

L'Edge Function [`supabase/functions/muse-api/index.ts`](supabase/functions/muse-api/index.ts) expose un accès API sécurisé au livre de recettes d'un foyer précis, sans affaiblir les politiques RLS existantes.

### 1. Récupérer l'ID du foyer

Ouvrez l'application → cliquez sur la pilule du foyer en haut à droite (**Foyer & Compte**) → copiez l'**Identifiant du foyer (`MUSE_HOUSEHOLD_ID`)** affiché dans la section *Vos foyers*.

### 2. Configurer les secrets Supabase

Créez une clé secrète forte pour `MUSE_API_KEY` (par exemple avec `openssl rand -hex 32`) puis enregistrez les deux secrets dans Supabase :

```bash
supabase secrets set \
  MUSE_API_KEY="<votre-cle-api-secrete>" \
  MUSE_HOUSEHOLD_ID="<uuid-du-foyer>"
```

### 3. Déployer la fonction

La configuration `verify_jwt = false` est déclarée dans [`supabase/config.toml`](supabase/config.toml). Déployez la fonction avec :

```bash
supabase functions deploy muse-api
```

### 4. Exemples `curl`

Remplacez `<PROJECT_REF>` par la référence de votre projet Supabase et `<MUSE_API_KEY>` par votre clé secrète.

#### Lister les recettes (`GET /recipes`)

Filtres optionnels : `status` (`a_tester`, `favorite`, `archivee`, `a_completer`), `season`, `effort` (`express`, `semaine`, `plaisir`), `q`.

```bash
curl -sS "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/recipes?status=a_tester&effort=express&q=tomate" \
  -H "x-api-key: <MUSE_API_KEY>"
```

#### Importer / mettre à jour une recette (`POST /recipes`)

Accepte un objet recette ou un tableau de recettes pour l'import en masse. L'upsert se fait sur `(household_id, external_id)` et crée automatiquement les tags manquants.

```bash
curl -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/recipes" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{
    "external_id": "muse-pasta-citron-001",
    "title": "Pâtes au citron et parmesan",
    "description": "Un plat express et parfumé pour les soirs de semaine.",
    "servings": 2,
    "prep_time": 5,
    "cook_time": 12,
    "ingredients": [
      { "id": "ing-1", "name": "Spaghetti", "quantity": 200, "unit": "g" },
      { "id": "ing-2", "name": "Citron bio", "quantity": 1, "unit": "" },
      { "id": "ing-3", "name": "Parmesan râpé", "quantity": 60, "unit": "g" }
    ],
    "steps": [
      "Cuire les pâtes al dente dans une grande casserole d’eau salée.",
      "Mélanger le zeste, le jus de citron, le parmesan et un peu d’eau de cuisson.",
      "Enrober les pâtes hors du feu et servir immédiatement."
    ],
    "tags": ["Végétarien", "Express", "Italien"],
    "rating": 5,
    "emoji": "🍋",
    "accent_color": "#F6E7B4",
    "source_url": "https://exemple.fr/recettes/pates-citron",
    "source_name": "Muse",
    "status": "favorite",
    "season": ["printemps", "ete"],
    "effort": "express",
    "notes": "Ajouter du poivre noir fraîchement moulu."
  }'
```

#### Mettre à jour note, statut, notes ou tags (`PATCH /recipes/:id`)

```bash
curl -sS -X PATCH "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/recipes/<RECIPE_UUID>" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{
    "rating": 5,
    "status": "favorite",
    "notes": "Validé à l’unanimité !",
    "tags": ["Favori", "Express"]
  }'
```

### 5. Calendrier des menus (`/meal-plans`)

Format d'`external_id` recommandé pour Muse :
- `muse:YYYY-Www:YYYY-MM-DD:midi|soir` (avec suffixe libre si plusieurs repas occupent le même créneau, ex. `muse:2026-W51:2026-12-15:soir:entree`).

#### Lire une semaine ISO (`GET /meal-plans`)

Accepte `week=YYYY-Www`, `from=YYYY-MM-DD&to=YYYY-MM-DD` (max 62 jours), ou aucun paramètre (semaine ISO courante).

```bash
curl -sS "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/meal-plans?week=2026-W51" \
  -H "x-api-key: <MUSE_API_KEY>"
```

#### Planifier / mettre à jour des repas (`POST /meal-plans`)

Accepte un objet ou un tableau d'objets. Upsert idempotent sur `(household_id, external_id)`.

```bash
curl -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/meal-plans" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{
    "external_id": "muse:2026-W51:2026-12-15:soir",
    "planned_date": "2026-12-15",
    "meal_slot": "soir",
    "recipe_id": "<RECIPE_UUID>",
    "servings_override": 2,
    "position": 0
  }'
```

#### Déplacer ou modifier un repas (`PATCH /meal-plans/:id`)

Champs autorisés : `planned_date`, `meal_slot`, `recipe_id`, `servings_override`, `position`.

```bash
curl -sS -X PATCH "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/meal-plans/<MEAL_PLAN_UUID>" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{
    "planned_date": "2026-12-16",
    "meal_slot": "midi",
    "servings_override": 4
  }'
```

### 6. Mes produits (`/pantry`)

La présence d'une ligne dans `pantry_items` signifie que le produit est en cuisine ; son absence signifie qu'il est manquant (aucun statut intermédiaire).

- `GET /pantry` : liste les produits présents chez le foyer (paramètre optionnel `q`).
- `POST /pantry` : objet ou tableau. Upsert idempotent par nom canonique (normalisé côté serveur). Champs : `name` (requis), `quantity` (optionnel), `unit` (optionnel), `quantity_label` (optionnel).
- `PATCH /pantry/:id` : met à jour `quantity`, `unit`, `quantity_label`.

```bash
curl -sS "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/pantry" \
  -H "x-api-key: <MUSE_API_KEY>"
```

### 7. En attente, Courses & historique (`/shopping-items`, `/shopping-history`)

Format d'`external_id` recommandé pour Muse :
- `muse:YYYY-Www:slug-produit` (pour les ingrédients de la semaine)
- `muse:must-have:slug-produit` (pour les récurrents du foyer)

#### Lister les articles (`GET /shopping-items`)

Paramètres optionnels : `checked=true|false`, `in_cart=true|false`, `in_pantry=true|false`, `include_archived=true|false` (défaut `false`), `q`.
Chaque article retourne `in_cart` (dans *Courses* ou encore *En attente*) et `in_pantry` (calculé en direct depuis `pantry_items`).

```bash
curl -sS "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/shopping-items?checked=false" \
  -H "x-api-key: <MUSE_API_KEY>"
```

#### Générer depuis des recettes ou une semaine (`POST /shopping-items/from-recipes`)

Normalise, fusionne les doublons et crée des lignes *En attente* (`in_cart: false`), avec `in_pantry` calculé strictement depuis `pantry_items` (jamais présumé).

```bash
curl -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/shopping-items/from-recipes" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{ "week": "2026-W51" }'
```

#### Ajouter / réactiver des articles en masse (`POST /shopping-items`)

Upsert sur `(household_id, external_id)`, réactive automatiquement (`archived_at = null`) et alimente `shopping_history`. Par défaut `in_cart: true` (ajout direct dans *Courses*).

```bash
curl -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/shopping-items" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '[
    {
      "external_id": "muse:2026-W51:rigatoni",
      "name": "Rigatoni",
      "quantity": "500 g",
      "category": "Pâtes, riz & céréales",
      "source": "Menu semaine 51",
      "in_cart": true,
      "checked": false
    }
  ]'
```

#### Cocher ou modifier un article (`PATCH /shopping-items/:id`)

Champs autorisés : `name`, `canonical_name`, `quantity`, `category`, `source`, `prep_notes`, `sources`, `needed_quantity`, `needed_unit`, `in_cart`, `checked`.

```bash
curl -sS -X PATCH "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/shopping-items/<ITEM_UUID>" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{ "in_cart": true }'
```

#### Archiver tous les articles cochés (`POST /shopping-items/archive-checked`)

```bash
curl -sS -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/shopping-items/archive-checked" \
  -H "x-api-key: <MUSE_API_KEY>"
```

#### Consulter l'historique d'autocomplétion (`GET /shopping-history`)

```bash
curl -sS "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/shopping-history?q=skyr&limit=20" \
  -H "x-api-key: <MUSE_API_KEY>"
```

### 8. Statut de validation du panier (`/cart`)

Cycle de vie du panier du foyer : `draft` → `validated` → `processing` → `ordered`.
Lorsque l'utilisateur clique sur **« Valider mes courses »** dans l'onglet Courses, le statut passe à `validated` : l'agent peut alors détecter le panier validé, passer le statut à `processing`, exécuter la commande puis marquer `ordered`.

#### Lire l'état et les articles du panier (`GET /cart`)

```bash
curl -sS "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/cart" \
  -H "x-api-key: <MUSE_API_KEY>"
```

Retourne `{ "cart": { "status", "validated", "validated_at", "updated_at", "item_count", "items" } }`.

#### Mettre à jour le statut du panier (`PATCH /cart`)

```bash
curl -sS -X PATCH "https://<PROJECT_REF>.supabase.co/functions/v1/muse-api/cart" \
  -H "Content-Type: application/json" \
  -H "x-api-key: <MUSE_API_KEY>" \
  -d '{ "status": "processing" }'
```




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

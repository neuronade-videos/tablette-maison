# Tablette Maison

Appli d'organisation familiale (usage familial) : écran mural sur tablette + téléphones des parents.

- **Appli** : React + Vite, installable (PWA). Hébergée sur Vercel.
- **Données** : Supabase (région Europe), sécurité ligne par ligne, temps réel.
- **Google Agenda** : synchro dans les deux sens avec un agenda dédié « Tablette Maison (essai) »
  (fonctions `google-auth` et `google-sync`, relancée toutes les 2 minutes par le serveur et après chaque modification).

## Comptes
- Parents : e-mail + mot de passe. Le premier parent crée la famille ; l'autre rejoint avec un code.
- Tablette : pas de compte à créer. Un parent génère un code (Réglages → Relier la tablette), la tablette le saisit.
- Enfants : simples membres de la famille, sans compte.

## Développement
```
cp .env.example .env   # remplir avec l'URL et la clé publique Supabase
npm install
npm run dev
```
Base de données : `supabase/migrations/`. Fonctions serveur : `supabase/functions/` (au déploiement, `../_shared/x.ts` devient `./x.ts`, fichiers copiés à côté de `index.ts`).

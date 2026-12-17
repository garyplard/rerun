# Construire l’app v0.38.1 hors du VPS

Après fusion sur `dev`, définir les variables GitHub Actions du dépôt. Obligatoires : `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Utiliser uniquement la clé Supabase publiable. Facultatives : `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `ADMIN_EMAILS`, `NEXT_PUBLIC_OAUTH_PROVIDERS`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_HCAPTCHA_SITE_KEY`.

Ces valeurs sont intégrées à l’image. Ne jamais importer le .env de production, une clé service_role ou un secret. Ne renseigner ADMIN_EMAILS que si ces adresses peuvent être divulguées.

Lancer manuellement **Build self-host app v0.38.1** sur dev. Cela publie l’app linux/amd64 sur GHCR ; vérifier la visibilité du package et les droits de lecture du VPS. Conserver la référence par digest du résumé. Utiliser le moteur officiel `ghcr.io/rerun-build/rerun-engine:0.38.1`. Aucune migration ni aucun déploiement dans ce workflow.

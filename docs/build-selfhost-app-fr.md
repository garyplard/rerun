# Construire les versions stables de l’app hors du VPS

Après fusion sur `dev`, définir les variables GitHub Actions du dépôt. Obligatoires : `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Utiliser uniquement la clé Supabase publiable. Facultatives : `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `ADMIN_EMAILS`, `NEXT_PUBLIC_OAUTH_PROVIDERS`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_HCAPTCHA_SITE_KEY`.

Ces valeurs sont intégrées à l’image. Ne jamais importer le .env de production, une clé service_role ou un secret. Ne renseigner ADMIN_EMAILS que si ces adresses peuvent être divulguées.

Une fois actif sur dev, le workflow vérifie à la minute 17 de chaque heure les releases stables vX.Y.Z du dépôt officiel, depuis v0.38.1 incluse. Le premier passage rattrape les versions déjà sorties. Brouillons, préreleases et versions déjà publiées sont ignorés. Jusqu’à 32 versions manquantes par passage ; un échec est retenté au passage suivant. Le lancement manuel effectue le même contrôle.

Chaque image linux/amd64 est construite au commit exact du tag et publiée sous ghcr.io/garyplard/rerun-app:X.Y.Z. Vérifier la visibilité et les droits du package ; utiliser le digest du résumé et le moteur officiel de même version. Aucune migration ni aucun déploiement. GitHub peut suspendre le planning après 60 jours sans activité sur le dépôt public.

## Branche miroir

Le workflow reste sur dev. À chaque passage, indépendamment des images déjà publiées, il crée ou avance stable au commit exact de la version stable la plus élevée. Il ne fusionne pas dev, ne pousse pas de tags et ne force jamais un push. Une divergence ou un refus de GitHub bloque la publication. Réserver stable au miroir ; les personnalisations restent sur dev.

Chaque image manquante est construite depuis le fork au SHA de sa release, vérifié dans l’historique de stable. Les anciennes versions gardent ainsi leur propre source et ne sont pas construites à partir de la pointe actuelle. Seul le job miroir dispose de contents: write ; aucun accès au VPS.

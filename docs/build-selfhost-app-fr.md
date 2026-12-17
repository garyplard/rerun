# Construire les versions stables de l’app hors du VPS

Après fusion sur `fork-ci`, définir les variables GitHub Actions du dépôt. Obligatoires : `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Utiliser uniquement la clé Supabase publiable. Facultatives : `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `ADMIN_EMAILS`, `NEXT_PUBLIC_OAUTH_PROVIDERS`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_HCAPTCHA_SITE_KEY`.

Ces valeurs sont intégrées à l’image. Ne jamais importer le .env de production, une clé service_role ou un secret. Ne renseigner ADMIN_EMAILS que si ces adresses peuvent être divulguées.

Une fois actif sur fork-ci, le workflow vérifie à la minute 17 de chaque heure les releases stables vX.Y.Z du dépôt officiel, depuis v0.38.1 incluse. Le premier passage rattrape les versions déjà sorties. Brouillons, préreleases et versions déjà publiées sont ignorés. Jusqu’à 32 versions manquantes par passage ; un échec est retenté au passage suivant. Le lancement manuel effectue le même contrôle.

Chaque image linux/amd64 est construite au commit exact du tag et publiée sous ghcr.io/garyplard/rerun-app:X.Y.Z. Vérifier la visibilité et les droits du package ; utiliser le digest du résumé et le moteur officiel de même version. Aucune migration ni aucun déploiement. GitHub peut suspendre le planning après 60 jours sans activité sur le dépôt public.

## Miroir strict

La CI vit sur fork-ci. dev, les autres branches amont et les tags amont sont reproduits à l’identique ; stable reste un alias de la dernière release stable. Les branches propres au fork ne sont pas supprimées. Une collision de noms non gérée bloque la synchronisation. Le premier passage enregistre les références amont présentes à ce moment-là ; les noms disparus avant cet inventaire ne sont pas supprimés.

Chaque passage rebase localement les commits propres à fork-ci sur le nouveau dev amont. Seulement si le rebase réussit, les changements du miroir, suppressions et déplacements inclus, et la nouvelle tête de fork-ci sont envoyés ensemble, avec contrôle des anciennes valeurs. Un conflit, une protection de branche ou une permission insuffisante bloque le push ; les builds ne démarrent pas. Les images ne sont publiées que pour les releases stables, au SHA exact dans le fork. Aucune synchronisation de PR, issues, secrets ou réglages.

**Activation distincte, après revue et accord** : conserver une référence de sauvegarde de fork-ci, vérifier les workflows hérités et les protections, configurer un environnement protégé fork-mirror avec approbateur obligatoire, puis définir fork-ci comme branche par défaut. Le jeton du job doit pouvoir mettre à jour les refs concernées (y compris celles modifiant des workflows). Ne pas élargir les permissions en cas de refus sans revue. ENABLE_STRICT_MIRROR doit être défini à true pour activer. Ne pas activer avant accord sur le premier réalignement. Sur le fork, rien à changer sur le VPS.

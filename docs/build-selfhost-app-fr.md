# Construire les versions stables de l’app hors du VPS

Après fusion sur `fork-ci`, définir les variables GitHub Actions du dépôt. Obligatoires : `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Utiliser uniquement la clé Supabase publiable. Facultatives : `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN`, `ADMIN_EMAILS`, `NEXT_PUBLIC_OAUTH_PROVIDERS`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_HCAPTCHA_SITE_KEY`.

Ces valeurs sont intégrées à l’image. Ne jamais importer le .env de production, une clé service_role ou un secret. Ne renseigner ADMIN_EMAILS que si ces adresses peuvent être divulguées.

Une fois actif sur fork-ci, le workflow n’a plus de passage planifié : il vérifie les releases stables vX.Y.Z du dépôt officiel, depuis v0.38.1 incluse, à chaque lancement (workflow_dispatch). Le premier passage rattrape les versions déjà sorties. Brouillons, préreleases et versions déjà publiées sont ignorés. Jusqu’à 32 versions manquantes par lancement ; un échec est retenté au lancement suivant.

Chaque image linux/amd64 est construite au commit exact du tag et publiée sous ghcr.io/garyplard/rerun-app:X.Y.Z. Le workflow relève la limite de heap Node du build à 12 Go en patchant la copie du Dockerfile sur le runner, sans toucher au code amont ; ce patch échoue explicitement si le Dockerfile amont change. Vérifier la visibilité et les droits du package ; utiliser le digest du résumé. Aucun tag latest, aucune copie ni promotion du moteur : le package ghcr.io/garyplard/rerun-engine n’est plus alimenté, le moteur se tire directement depuis ghcr.io/rerun-build/rerun-engine:X.Y.Z. Aucune migration ni aucun déploiement.

## Miroir strict

La CI vit sur fork-ci. dev, les autres branches amont et les tags amont sont reproduits à l’identique ; stable reste un alias de la dernière release stable. Les branches propres au fork ne sont pas supprimées. Une collision de noms non gérée bloque la synchronisation. Le premier passage enregistre les références amont présentes à ce moment-là ; les noms disparus avant cet inventaire ne sont pas supprimés.

Chaque passage rebase localement les commits propres à fork-ci sur le nouveau dev amont. Seulement si le rebase réussit, les changements du miroir, suppressions et déplacements inclus, et la nouvelle tête de fork-ci sont envoyés ensemble, avec contrôle des anciennes valeurs. Un conflit, une protection de branche ou une permission insuffisante bloque le push ; les builds ne démarrent pas. Les images ne sont publiées que pour les releases stables, au SHA exact dans le fork. Aucune synchronisation de PR, issues, secrets ou réglages.

**Activation distincte, après revue et accord** : conserver une référence de sauvegarde de fork-ci, vérifier les workflows hérités et les protections, configurer un environnement protégé fork-mirror avec approbateur obligatoire, puis définir fork-ci comme branche par défaut. Le jeton du job doit pouvoir mettre à jour les refs concernées (y compris celles modifiant des workflows). Ne pas élargir les permissions en cas de refus sans revue. ENABLE_STRICT_MIRROR doit être défini à true pour activer. Ne pas activer avant accord sur le premier réalignement. Sur le fork, rien à changer sur le VPS.

## Mettre à jour le VPS sans compiler

1. Depuis le répertoire de l'instance, conserver le `.env` local, le projet Compose `rerun` et le volume existant `rerun_engine-data`. Ajouter `docker-compose.ghcr.yml` à côté du Compose d'origine.
2. `RERUN_IMAGE_TAG` est obligatoire, sans valeur par défaut : Compose refuse de démarrer sans lui. Il fixe le même numéro de version pour l'app (`ghcr.io/garyplard/rerun-app`) et le moteur officiel (`ghcr.io/rerun-build/rerun-engine`). Avant la bascule, vérifier que les deux tags existent pour cette release et la bonne architecture, puis exporter `RERUN_IMAGE_TAG` pour toute l'intervention.
3. Valider la configuration avec `docker compose -p rerun -f docker-compose.ghcr.yml config --quiet`, puis télécharger les images avec la même commande Compose suivie de `pull app engine` (à la place de `config --quiet`). Vérifier l'espace après chaque téléchargement. Ne pas purger les images ou volumes pour faire de la place sans identifier ce qu'il faut conserver.
4. Lire les notes de mise à jour de toutes les versions traversées. Vérifier les migrations en attente avec la CLI Supabase et les fichiers SQL de la release exacte. Conserver les anciennes images, suspendre les écritures, sauvegarder la base et le volume moteur et vérifier les sommes de contrôle. Appliquer ensuite les migrations avant de démarrer les nouvelles images.
5. Démarrer avec `docker compose -p rerun -f docker-compose.ghcr.yml up -d --no-build`. Vérifier les images actives, l'app, le moteur, l'accès aux données et Smart routing. Le retour arrière après migration nécessite aussi la restauration des données d'avant bascule, pas seulement les anciennes images.

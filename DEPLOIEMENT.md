# Mise en ligne gratuite : Neon (base) + Render (application)

Une seule application est déployée : le serveur Node sert l'API **et** l'interface Angular.
Les offres gratuites évoluent : vérifiez les conditions actuelles sur neon.tech et render.com avant de vous lancer.
Cette procédure n'a pas été essayée sur les vrais services (seulement sur une copie propre en local, avec la même
commande de démarrage).

## 1. La base de données (Neon)
1. Créez un compte sur https://neon.tech, puis un projet (choisissez une région européenne).
2. Copiez la **chaîne de connexion** (`postgres://…@…neon.tech/…?sslmode=require`). Gardez-la secrète.

## 2. Le code sur GitHub
1. Créez un dépôt GitHub **privé** et déposez-y le contenu du zip (dossier `chants-messe` : `package.json`, `src`, `frontend`, `render.yaml`…).
   Le fichier `.gitignore` exclut déjà `node_modules`, `.env` et les PDF.
2. Ne mettez jamais la chaîne de connexion ni le jeton dans le dépôt.

## 3. L'application (Render)
1. Sur https://render.com : **New → Blueprint**, choisissez le dépôt. Render lit `render.yaml`.
2. Quand il le demande, collez la chaîne Neon dans `DATABASE_URL`. `API_TOKEN` est généré automatiquement.
3. Lancez le déploiement. Au premier démarrage, les tables sont créées toutes seules (`npm run start:prod`).
4. Ouvrez l'adresse `https://….onrender.com`. L'application demande le **jeton** : copiez la valeur de `API_TOKEN`
   (Render → Environment) et collez-la une fois par navigateur.

## 4. Reprendre vos chants existants (facultatif)
Depuis votre ordinateur, avec le projet installé (`npm install`) :
```bash
DATABASE_URL="<chaîne Neon>" npm run import:feuille -- "Sainte Famille 27_12_2026.pdf"
```

## À savoir
- **Mise en veille** : l'offre gratuite de Render endort le service après environ 15 minutes sans visite ; la première page met alors
  de l'ordre d'une minute à s'afficher. Neon peut aussi se réveiller lentement (le délai de connexion est prévu pour cela).
  Ouvrez l'application un peu avant d'en avoir besoin le dimanche.
- **Espace** : les PDF insérés dans les diaporamas (15 Mo max chacun) sont stockés dans la base Neon, dont l'offre gratuite a un volume limité ; ils sont supprimés avec la messe.
- **Sauvegarde** : `pg_dump "<chaîne Neon>" > sauvegarde.sql` de temps en temps (les chants sont le vrai capital).
- **Mises à jour** : un `git push` redéploie. Si une version change le schéma, la section « Mise à jour d'une base » du README donne les commandes.
- **Sécurité** : le jeton est la seule protection (une personne = un jeton). Ne partagez pas l'adresse avec le jeton.

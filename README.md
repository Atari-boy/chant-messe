# Chants & messes

API Node.js / TypeScript (Fastify) + PostgreSQL pour gérer une bibliothèque de chants,
préparer une messe, retoucher le brouillon de la feuille de chant et la générer en PDF.

## Interface Angular (dossier `frontend/`)

```bash
cd frontend && npm install
npm start            # http://localhost:4200, proxy vers l'API sur le port 3000 (lancer aussi le backend)
npm test             # tests unitaires (Vitest)
npm run build        # compile vers frontend/dist/frontend/browser
```

Une fois compilée, l'interface est **servie par le backend** (même adresse que l'API, un seul déploiement) :
le dossier est détecté automatiquement, ou indiqué par `FRONTEND_DIST`.
Écrans disponibles : liste des messes, assemblage d'une messe (infos, image, sections avec chant ou texte libre,
ordre par glisser-déposer ou boutons ↑↓, ajout/retrait de sections, génération des brouillons, téléchargement des PDF).
Retouche des brouillons (bouton « Retoucher » sous chaque document) : feuille = blocs (style titre/bloc, étiquette, texte),
diaporama = diapositives (texte / vide ; la 1re, image + préambule, reste en place) ; ajout, suppression, ↑↓, enregistrement,
et « Enregistrer et télécharger le PDF ». Régénérer le brouillon efface ces retouches (confirmation demandée).
Bibliothèque de chants (menu « Chants ») : recherche par titre/auteur, création, modification, suppression.
Un chant se saisit partie par partie (refrain, couplets) ou en **collant le chant entier** avec des lignes d'étiquette
(`Refrain :`, `Couplet 1 :`, … ; une étiquette seule répète la partie déjà définie). L'« ordre de chant » peut être
généré (refrain entre chaque couplet) puis ajusté. Les sections cochées « habituelles » rendent le chant
prioritaire dans le sélecteur de cette section. Supprimer un chant utilisé demande une seconde confirmation
et vide ses sections dans les messes concernées (les brouillons déjà générés ne changent pas).
Si l'API est protégée par `API_TOKEN`, l'interface demande le jeton à la première visite.

Mise en ligne gratuite : voir `DEPLOIEMENT.md` (Neon + Render, `render.yaml` fourni).

## Démarrage du backend

```bash
npm install
cp .env.example .env        # puis renseigner DATABASE_URL (Neon, ou PostgreSQL local)
export $(grep -v '^#' .env | xargs)   # ou définir les variables comme vous préférez
npm run db:init             # crée les tables et les 14 sections de base
npm run dev                 # API sur http://localhost:3000
```

Prérequis : Node 20+. Pour l'import d'une ancienne feuille PDF : `pdftotext` (poppler-utils).

## Importer un tableau mensuel (PDF)

Messes → **Importer un tableau mensuel (PDF)** : choisir un ou plusieurs tableaux (joindre ensemble ceux qui se renvoient
l'un à l'autre). Le PDF est lu côté serveur (grille et texte) ; l'aperçu propose une messe par ligne :
- date et titre modifiables (« Mercredi des Cendres » : date calculée d'après Pâques) ;
- chants du tableau rapprochés de la bibliothèque (accents, casse, ponctuation ignorés ; choix automatique à partir de 85 % de
  ressemblance, sinon suggestions ou « Chercher un autre chant… ») ;
- Psaume et Prière universelle : texte libre (« S » devient « Seigneur ») ;
- chants communs du mois (Kyrie, Gloria, Alléluia, Sanctus, Anamnèse, Agneau de Dieu), « IDEM FÉVRIER » et « Voir le commun de
  Janvier » résolus si le tableau du mois visé est joint ;
- « 1-2 », « 3-5 »… = **couplets à chanter**, enregistrés par section (champ « Couplets » de l'assemblage) : la feuille et le
  diaporama n'affichent que ces couplets (refrain inclus) ;
- cases « FM » / « idem » / vides signalées en jaune. Toutes les messes cochées sont créées d'un coup (tout ou rien).

## Notre Père et Credo

À la création d'une messe (formulaire, canevas ou tableau mensuel), les sections **Notre Père** et **Credo** reçoivent automatiquement
les chants « Notre Père (feuille de chant) » / « Credo (feuille de chant) » pour la feuille de chant, et « Notre Père » / « Credo »
pour le diaporama — à condition que ces chants existent dans la bibliothèque (titres exacts, accents et casse ignorés).

## Dupliquer une messe

Liste des messes → **Dupliquer** : choisir le titre et la date de la copie (proposée une semaine plus tard).
Sont copiés : les sections (noms, ordre, chants, chant du diaporama, textes libres, « afficher sur les diapositives »).
Ne sont pas repris : l'image, le préambule et les brouillons (à régénérer pour la nouvelle messe).

## Importer des chants en lot (documents Word)

Bibliothèque → **Importer des chants…** : choisissez des fichiers `.docx` ou tout un dossier
(« chants … par catégorie »). L'analyse se fait dans le navigateur ; rien n'est enregistré avant « Importer ».

- **Section habituelle** : déduite du nom du dossier (`7-offertoire`, `5b- Acclamation…` → Alléluia, `9b-Notre Père`…).
  Dossiers sans équivalent (Annonces, Baptême, Rameaux…) : chant importé sans section habituelle.
- **Titre** : nom du fichier sans le préfixe du dossier ; `_` redevient apostrophe/virgule quand c'est sûr, sinon `?`
  et le chant est signalé « titre à vérifier » (les accents perdus dans le nom du fichier ne sont pas récupérables). Titre modifiable dans l'aperçu.
- **Parties et ordre de chant** : étiquettes `Ouverture : couplet 1`, `refrain`, … dans l'ordre du document ;
  une étiquette répétée sans texte ajoute le refrain à l'ordre. Sans étiquette : un seul bloc (« Couplet 1 »).
- **Doublons** : un même titre trouvé dans plusieurs dossiers = un seul chant avec plusieurs sections habituelles ;
  un titre déjà en bibliothèque est décoché d'office.
- Ignorés : fichiers non `.docx`, fichiers « (ne pas utiliser…) ».
- **Journal** : le bouton « Télécharger le journal (.txt) » liste les chants à vérifier (avertissements, source, état) et les fichiers ignorés.

## Importer une feuille existante (pour amorcer la bibliothèque)

```bash
npm run import:feuille -- "Sainte Famille 27_12_2026.pdf"
npm run feuille:pdf -- 1 sortie.pdf     # brouillon + PDF de la messe n° 1, sans passer par l'API
```

L'import crée un chant par section (titre « Ouverture – … (importé) », à renommer) et une messe.
Il lit des étiquettes du type `Ouverture : couplet 1 :` / `Ouverture : refrain :`.
Les lignes coupées par la mise en page (sans ponctuation, suivies d'une minuscule) sont recollées.

## Réglages de la feuille et des messes (changements du 22/12/2026)
- Séparateur **double** entre les sections de la feuille de chant ; PDF de la feuille et du diaporama nommés `Titre AAAA-MM-JJ` (ex. `Sainte Famille 2027-03-01.pdf`).
- Sections à **étiquette simple** (`section_modele.etiquette_simple`) : Psaume, Alléluia, Credo, Prières universelles, Anamnèse, Notre Père.
  Sur la feuille : un seul bloc « Psaume : » (texte des parties dans l'ordre de chant, sans « refrain » ni « couplet n »).
- Alléluia : « Afficher sur les diapositives » **décoché** à l'ajout (`section_modele.afficher_diapos_defaut`).
- **Chant différent pour le diaporama** (`messe_section.chant_diapos_id`), possible sur toute section (surtout Credo et Notre Père :
  version courte sur la feuille, version complète projetée). Sans chant de feuille, il est refusé (400).
- Chant : liens facultatifs `url_ecoute` et `url_partition` (http/https uniquement), affichés dans la liste et dans l'assemblage.
- **Filets** : simple entre les parties d'un même chant (refrain, couplets), **double** entre deux chants. Chaque bloc du brouillon
  porte son réglage (`separateur`), modifiable dans l'écran de retouche.
- **Canevas** (`canevas`, `canevas_section`) : « Messe ordinaire » (14 sections, canevas par défaut, non supprimable) et ceux que vous
  enregistrez depuis une messe (« Enregistrer comme canevas… » : noms, ordre et affichage sur les diapos des sections, jamais les chants).
  Une nouvelle messe copie le canevas choisi (liste déroulante à la création) ; page « Gérer les canevas » pour renommer/supprimer.
  API : `GET/POST /api/canevas` (corps `{nom, messe_id, remplacer?}`), `PATCH/DELETE /api/canevas/:id`, `POST /api/messes` accepte `canevas_id`.
- **PDF du diaporama** nommé `Titre AAAA-MM-JJ` (ex. `Sainte Famille 2027-03-01.pdf`).
- **PDF insérés dans le diaporama** : dans « Retoucher » du diaporama, « + PDF… » sous une diapositive envoie un PDF (15 Mo max,
  non protégé par mot de passe) dont **toutes les pages** sont insérées à cet endroit. Chaque page est redimensionnée pour tenir dans
  une page 4:3 (feuille blanche centrée sur le fond bleu). Stockage en base (`messe_pdf`) ; un PDF retiré du brouillon puis enregistré est
  supprimé. API : `POST /api/messes/:id/pdfs?nom=…` (corps `application/pdf`), `GET /api/messes/:id/pdfs/:pdfId`, diapositive `{type:'pdf', pdf_id}`.
  Limites : pas de choix de pages (tout le PDF) ; une page pivotée (`/Rotate`) n'est pas redressée.
- Messe : lien vers aelf.org (textes du jour) construit avec la date, ouvert en pop-up si le navigateur l'autorise.

## Principales routes (préfixe /api)

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/chants?q=&section=` | Recherche (titre, auteur) ; `section` = id d'une section habituelle |
| GET / POST | `/chants`, `/chants/:id` | Lire / créer un chant (parties + ordre de chant) |
| PUT | `/chants/:id` | Modifier (remplacement complet du contenu) |
| DELETE | `/chants/:id[?force=true]` | Supprimer ; 409 + liste des messes si le chant est utilisé |
| GET / POST | `/messes`, `/messes/:id` | Lister / créer (avec les sections de base) / lire |
| PUT / DELETE | `/messes/:id` | Modifier titre, date, préambule / supprimer |
| POST / PATCH / DELETE | `/messes/:id/sections[/:sid]` | Ajouter, modifier (chant, texte libre, nom), retirer une section |
| PUT | `/messes/:id/sections/ordre` | Réordonner : `{ "ids": [..] }` |
| POST | `/messes/:id/feuille/brouillon[?force=true]` | Générer le brouillon (409 s'il existe déjà, sauf `force`) |
| GET / PUT | `/messes/:id/feuille/brouillon` | Lire / remplacer les blocs (retouches manuelles) |
| GET | `/messes/:id/feuille.pdf` | PDF généré à la volée à partir du brouillon |
| PUT / GET / DELETE | `/messes/:id/image` | Image de la 1re diapositive (corps brut `image/jpeg` ou `image/png`, 1 Mo max) |
| POST | `/messes/:id/diapos/brouillon[?force=true]` | Générer le brouillon du diaporama (`{"max_lignes": 14}` en option) |
| GET / PUT | `/messes/:id/diapos/brouillon` | Lire / remplacer les diapositives (`{"diapos":[{"type":"image\|vide\|texte","texte":…}]}`) |
| GET | `/messes/:id/diapos.pdf` | Diaporama PDF 4:3 (fond bleu marine, texte blanc en gras) |

Exemple de chant :

```json
{
  "titre": "Mon chant", "auteur": "Anonyme",
  "parties": [
    { "cle": "c1", "type": "couplet", "numero": 1, "texte": "Premier couplet" },
    { "cle": "r",  "type": "refrain", "texte": "Le refrain" }
  ],
  "sequence": ["c1", "r", "c1", "r"],
  "sections_habituelles": [14]
}
```

## Règles de génération de la feuille

- Titre (« Titre JJ/MM/AAAA »), préambule, puis un bloc par partie de la séquence, étiquette « Section : couplet 1 : ».
- Un refrain qui revient n'est pas réimprimé : étiquette seule (`"repeter_refrain": true` dans le corps de la requête pour tout réimprimer).
## Règles de génération du diaporama

- 1re diapositive : image + préambule (préambule seul si la messe n'a pas d'image).
- Une diapositive vide **avant chaque section affichée** et une à la fin (comme dans le diaporama fait à la main).
- Chant : une diapositive par partie de la séquence ; le refrain est réaffiché à chaque retour.
- Texte libre : une diapositive par paragraphe (blocs séparés par une ligne vide). Pour le Credo ou le Notre Père,
  la feuille peut garder une version abrégée (`texte_libre`) et les diapositives une version complète (`texte_diapos`).
- Section « pas de dia » (`afficher_diapos: false`) : aucune diapositive, pas de diapositive vide.
- Un texte de plus de 14 lignes est découpé ; la taille de police se réduit automatiquement pour tenir dans la diapositive.

- Les brouillons sont des **copies** : modifier un chant ensuite ne change pas un brouillon existant.

## Sécurité

Si `API_TOKEN` est défini, chaque requête doit envoyer `Authorization: Bearer <jeton>`.
À définir dès que l'API est publique. (`/api/sante` reste libre.)

## Tests

```bash
npm test                                                      # tests unitaires
TEST_DATABASE_URL=postgres://… npm test                        # + intégration (base jetable : les tables sont recréées)
npm run typecheck
```

## Pas encore fait

Comptes utilisateurs (seul le jeton `API_TOKEN` existe pour l'instant) ; test sur de vrais Neon/Render.

## Mise à jour d'une base déjà créée avec une version précédente du schéma

`npm run db:init` (et `npm run start:prod`, donc chaque déploiement sur Render) applique automatiquement `db/migrations.sql`,
qui est rejouable sans risque : rien à faire à la main pour les versions récentes. Les anciennes commandes ci-dessous
ne servent que pour des bases très anciennes.

```sql
ALTER TABLE messe_section ADD COLUMN IF NOT EXISTS texte_diapos TEXT;
ALTER TABLE messe_feuille_bloc ADD COLUMN IF NOT EXISTS style TEXT NOT NULL DEFAULT 'bloc' CHECK (style IN ('titre','bloc'));
ALTER TABLE messe_diapo DROP CONSTRAINT IF EXISTS messe_diapo_check;
ALTER TABLE messe_diapo ADD CONSTRAINT messe_diapo_check CHECK (type IN ('vide','image') OR texte IS NOT NULL);
```

## Suppression en lot, chants importés, couplets

- **Messes** et **Chants** : cases à cocher, « Tout sélectionner », « Supprimer la sélection » et « Supprimer toutes/tous… » (confirmation ; pour les chants utilisés dans des messes, seconde confirmation : les sections concernées sont vidées).
- **Chants importés** : les avertissements du journal sont aussi copiés dans les « Notes » du chant à l’import ; badge « Importé » ; « Non vérifié » si l'import a produit un avertissement (ceux du journal). Filtre « Statut » dans la liste ; bouton « Marquer comme vérifié » (liste et éditeur, qui permet aussi de revenir à « Non vérifié »). Les chants créés à la main n'ont aucun badge.
- **Couplets à chanter** (tableau mensuel ou champ « Couplets » d'une section) : c'est une liste — « 1-3 » = couplets 1 et 3, « 1-2-3-4 » = 1, 2, 3 et 4, « 6-7 » = 6 et 7. Le refrain est répété après chaque couplet gardé, sans s'empiler quand des couplets sont sautés.
- Création d'une messe : « Alléluia (feuille de chant) » est choisi par défaut pour la feuille de chant (section vide uniquement).

## Tableau mensuel (export PDF)

Dans « Messes », cochez les messes voulues puis « Générer le tableau mensuel (PDF) » : A4 paysage, une ligne par messe (date, titre, colonnes Ouverture / Psaume / Prière universelle / Offertoire / Communion / Envoi, couplets sous le chant, texte libre pour Psaume et prières universelles). Kyrie, Gloria, Alléluia, Sanctus, Anamnèse et Agnus Dei vont en en-tête (chant le plus fréquent) ; une messe qui s'en écarte l'indique en rouge dans sa première case. L'année liturgique (A/B/C) est calculée depuis la première messe (bascule au premier dimanche de l'Avent). API : `POST /api/messes/tableau.pdf` `{ids:[…]}`.

## Nouveautés (26/12/2026)

- **Chant / Texte libre** : basculer ne supprime plus rien. Le chant choisi et le texte saisi sont conservés ; seul le choix final (celui affiché) est utilisé pour générer les brouillons.
- **« Chant retouché »** : badge sur la section d'une messe dont la feuille ou le diaporama a été modifié à la main depuis la génération du brouillon (comparaison avec un instantané pris à la génération ; les brouillons générés avant cette version n'ont pas d'instantané et ne sont pas signalés). Régénérer le brouillon efface le badge.
- **Importation de chants** : bouton « Annuler l'importation » (les chants déjà créés pendant cette importation sont supprimés ; il faut recommencer).
- **Sauvegarde de sécurité** (Chants → « Sauvegarde de sécurité ») : fichier JSON de toute la bibliothèque ou de la sélection. **Restauration** : « ajouter à ma bibliothèque » (les chants de même titre ne sont pas recréés) ou « remplacer ma bibliothèque » (supprime tout puis restaure). API : `POST /api/chants/sauvegarde`, `POST /api/chants/restauration`.
- **Dupliquer un chant** : bouton sur chaque ligne (« Titre (copie) »).
- **Tableau mensuel PDF** (fichier « Grille janvier 2027 ») : occupe toute la hauteur de la page (police agrandie si possible, lignes étirées) ; « Communion (FM feuille de chant) » s'affiche « FM ».

## Opérations longues et changement de page

Génération de PDF (feuille, diaporama, tableau mensuel), analyse/création en lot, import de chants, sauvegarde et restauration continuent **en arrière-plan** quand on change de page dans l'application. Un bandeau en haut de l'écran indique l'opération en cours (avec l'avancement) et rappelle qu'on peut changer de page mais qu'il ne faut pas fermer l'onglet, puis affiche le résultat à la fin. Fermer ou recharger l'onglet pendant une opération demande confirmation. (Le bouton « Annuler l'importation » n'est disponible que sur la page d'import.)

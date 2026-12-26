-- Schéma PostgreSQL : bibliothèque de chants et préparation des messes
-- Flux : messe (sections + chants) -> brouillons modifiables -> PDF à la volée

-- ---------------------------------------------------------------
-- Modèle de messe : sections proposées par défaut (liste ordonnée)
-- Une messe peut en retirer, en ajouter, ou créer des sections libres.
-- ---------------------------------------------------------------
CREATE TABLE section_modele (
    id      SMALLINT PRIMARY KEY,
    ordre   SMALLINT NOT NULL UNIQUE,
    nom     TEXT     NOT NULL UNIQUE,
    -- TRUE : sur la feuille de chant, l'étiquette est le nom de la section seul (« Psaume : »),
    -- sans « refrain » ni « couplet n » ; le texte du chant est alors imprimé dans un seul bloc
    etiquette_simple       BOOLEAN NOT NULL DEFAULT FALSE,
    -- valeur initiale de « Afficher sur les diapositives » quand la section est ajoutée à une messe
    afficher_diapos_defaut BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO section_modele (id, ordre, nom, etiquette_simple, afficher_diapos_defaut) VALUES
    (1,  1,  'Ouverture',            FALSE, TRUE),
    (2,  2,  'Kyrie',                FALSE, TRUE),
    (3,  3,  'Gloria',               FALSE, TRUE),
    (4,  4,  'Psaume',               TRUE,  TRUE),
    (5,  5,  'Alléluia',             TRUE,  FALSE),
    (6,  6,  'Credo',                TRUE,  TRUE),
    (7,  7,  'Prières universelles', TRUE,  TRUE),
    (8,  8,  'Offertoire',           FALSE, TRUE),
    (9,  9,  'Sanctus',              FALSE, TRUE),
    (10, 10, 'Anamnèse',             TRUE,  TRUE),
    (11, 11, 'Notre Père',           TRUE,  TRUE),
    (12, 12, 'Agneau de Dieu',       FALSE, TRUE),
    (13, 13, 'Communion',            FALSE, TRUE),
    (14, 14, 'Envoi',                FALSE, TRUE);
-- Le Préambule n'est pas une section : texte + image attachés à chaque messe.

-- ---------------------------------------------------------------
-- Canevas : modèles de messe (liste de sections). « Messe ordinaire » = les 14 sections de base.
-- Une nouvelle messe copie les sections d'un canevas ; on peut aussi enregistrer une messe comme canevas.
CREATE TABLE canevas (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom        TEXT NOT NULL UNIQUE,
    par_defaut BOOLEAN NOT NULL DEFAULT FALSE      -- canevas utilisé si on n'en choisit pas ; non supprimable
);
CREATE UNIQUE INDEX canevas_defaut_uq ON canevas (par_defaut) WHERE par_defaut;

CREATE TABLE canevas_section (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    canevas_id        BIGINT   NOT NULL REFERENCES canevas(id) ON DELETE CASCADE,
    position          SMALLINT NOT NULL,
    nom               TEXT     NOT NULL,
    section_modele_id SMALLINT REFERENCES section_modele(id),   -- NULL = section libre
    afficher_diapos   BOOLEAN  NOT NULL DEFAULT TRUE,
    CONSTRAINT canevas_section_position_uq UNIQUE (canevas_id, position) DEFERRABLE INITIALLY DEFERRED
);

INSERT INTO canevas (nom, par_defaut) VALUES ('Messe ordinaire', TRUE);
INSERT INTO canevas_section (canevas_id, position, nom, section_modele_id, afficher_diapos)
  SELECT (SELECT id FROM canevas WHERE par_defaut), ordre, nom, id, afficher_diapos_defaut
    FROM section_modele ORDER BY ordre;

-- ---------------------------------------------------------------
-- Bibliothèque de chants (ajout / modification / suppression)
-- ---------------------------------------------------------------
CREATE TABLE chant (
    id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    titre   TEXT NOT NULL,          -- sert à la recherche, jamais imprimé
    auteur  TEXT,                   -- idem
    notes   TEXT,
    url_ecoute    TEXT,             -- lien vers le chant (YouTube, Spotify…)
    url_partition TEXT,             -- lien vers la partition (souvent un PDF)
    importe       BOOLEAN NOT NULL DEFAULT FALSE,  -- créé par l'import en lot
    a_verifier    BOOLEAN NOT NULL DEFAULT FALSE   -- importé avec une remarque : à contrôler
);
CREATE INDEX chant_titre_idx ON chant (lower(titre));

-- Parties d'un chant : refrain, couplet 1, couplet 2...
CREATE TABLE chant_partie (
    id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    chant_id  BIGINT NOT NULL REFERENCES chant(id) ON DELETE CASCADE,
    type      TEXT   NOT NULL CHECK (type IN ('refrain', 'couplet', 'autre')),
    numero    SMALLINT,             -- n° du couplet ; NULL pour un refrain
    texte     TEXT   NOT NULL,
    CHECK (type <> 'couplet' OR numero IS NOT NULL)
);
CREATE INDEX chant_partie_chant_idx ON chant_partie (chant_id);

-- Ordre de chant : une même partie peut revenir (couplet 1, refrain, couplet 2, refrain...)
CREATE TABLE chant_sequence (
    chant_id    BIGINT   NOT NULL REFERENCES chant(id) ON DELETE CASCADE,
    position    SMALLINT NOT NULL,
    partie_id   BIGINT   NOT NULL REFERENCES chant_partie(id) ON DELETE CASCADE,
    PRIMARY KEY (chant_id, position)
);

-- Sections où un chant est habituellement utilisé (aide au filtrage, facultatif)
CREATE TABLE chant_section_habituelle (
    chant_id    BIGINT   NOT NULL REFERENCES chant(id) ON DELETE CASCADE,
    section_id  SMALLINT NOT NULL REFERENCES section_modele(id),
    PRIMARY KEY (chant_id, section_id)
);

-- ---------------------------------------------------------------
-- Messes
-- ---------------------------------------------------------------
CREATE TABLE messe (
    id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    titre              TEXT NOT NULL,        -- ex. « Sainte Famille »
    date_messe         DATE NOT NULL,
    preambule          TEXT,                 -- texte sous l'image, 1re diapo
    image_data         BYTEA,                -- image de la 1re diapo (redimensionnée)
    image_mime         TEXT,
    brouillons_le      TIMESTAMPTZ,          -- dernière génération des brouillons
    genere_feuille     JSONB,                -- brouillon de la feuille tel que généré (pour repérer les retouches)
    genere_diapos      JSONB,                -- idem pour le diaporama : { diapos, groupes }
    cree_le            TIMESTAMPTZ NOT NULL DEFAULT now(),
    modifie_le         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sections d'UNE messe : retirables, ajoutables, renommables, réordonnables.
-- Une section = au plus un chant (ou un texte libre) ; un même chant peut
-- apparaître dans plusieurs sections, de la même messe ou de messes différentes.
CREATE TABLE messe_section (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    messe_id            BIGINT NOT NULL REFERENCES messe(id) ON DELETE CASCADE,
    position            SMALLINT NOT NULL,
    nom                 TEXT NOT NULL,                      -- copié du modèle, ou libre
    section_modele_id   SMALLINT REFERENCES section_modele(id),  -- NULL = section ajoutée
    chant_id            BIGINT REFERENCES chant(id) ON DELETE SET NULL,
    chant_diapos_id     BIGINT REFERENCES chant(id) ON DELETE SET NULL,  -- version différente pour le diaporama
                                                                         -- (ex. Credo complet) ; NULL = même chant
    texte_libre         TEXT,                               -- Psaume, Prières univ., Credo abrégé...
    texte_diapos        TEXT,                               -- version complète pour les diapos (ex. Credo entier) ;
                                                            -- NULL = on utilise texte_libre
    afficher_diapos     BOOLEAN NOT NULL DEFAULT TRUE,      -- FALSE : « pas de dia »
    couplets            TEXT,                               -- couplets à chanter (« 1-2 », « 3-5 ») ; NULL = tous
    utiliser_texte      BOOLEAN,                            -- choix final : TRUE = texte libre, FALSE = chant, NULL = selon ce qui est rempli
    CONSTRAINT messe_section_position_uq UNIQUE (messe_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX messe_section_chant_idx ON messe_section (chant_id);

-- ---------------------------------------------------------------
-- Brouillons modifiables à la main, avant génération des PDF.
-- Produits à partir des sections ; ce sont des COPIES : modifier ou
-- supprimer un chant ensuite ne change pas un brouillon existant.
-- ---------------------------------------------------------------

-- Brouillon de la feuille de chant : une suite de blocs
CREATE TABLE messe_feuille_bloc (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    messe_id    BIGINT   NOT NULL REFERENCES messe(id) ON DELETE CASCADE,
    position    SMALLINT NOT NULL,
    style       TEXT NOT NULL DEFAULT 'bloc' CHECK (style IN ('titre', 'bloc')),
    etiquette   TEXT,                 -- ex. « Ouverture : couplet 1 : » ; NULL pour titre/préambule
    texte       TEXT NOT NULL,        -- peut être vide (refrain répété : étiquette seule)
    separateur  TEXT NOT NULL DEFAULT 'double' CHECK (separateur IN ('simple', 'double')),
                                      -- filet sous le bloc : simple dans un même chant, double entre deux chants
    CONSTRAINT messe_feuille_bloc_position_uq UNIQUE (messe_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- PDF envoyés pour être insérés dans le diaporama (affiches, partitions, documents…)
CREATE TABLE messe_pdf (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    messe_id   BIGINT  NOT NULL REFERENCES messe(id) ON DELETE CASCADE,
    nom        TEXT    NOT NULL,
    nb_pages   INTEGER NOT NULL,
    data       BYTEA   NOT NULL,
    cree_le    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Brouillon du diaporama : une suite de diapositives
CREATE TABLE messe_diapo (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    messe_id    BIGINT   NOT NULL REFERENCES messe(id) ON DELETE CASCADE,
    position    SMALLINT NOT NULL,
    type        TEXT     NOT NULL,
    texte       TEXT,                 -- 'image' : préambule sous l'image ; 'vide' et 'pdf' : NULL
    pdf_id      BIGINT REFERENCES messe_pdf(id) ON DELETE CASCADE,     -- type 'pdf' : toutes les pages de ce PDF
    CONSTRAINT messe_diapo_position_uq UNIQUE (messe_id, position) DEFERRABLE INITIALLY DEFERRED,
    CONSTRAINT messe_diapo_type_ck CHECK (type IN ('image', 'vide', 'texte', 'pdf')),
    CONSTRAINT messe_diapo_texte_ck CHECK (type IN ('vide', 'image', 'pdf') OR texte IS NOT NULL),
    CONSTRAINT messe_diapo_pdf_ck CHECK ((type = 'pdf') = (pdf_id IS NOT NULL))
);

-- Schéma PostgreSQL : bibliothèque de chants et préparation des messes
-- Flux : messe (sections + chants) -> brouillons modifiables -> PDF à la volée

-- ---------------------------------------------------------------
-- Modèle de messe : sections proposées par défaut (liste ordonnée)
-- Une messe peut en retirer, en ajouter, ou créer des sections libres.
-- ---------------------------------------------------------------
CREATE TABLE section_modele (
    id      SMALLINT PRIMARY KEY,
    ordre   SMALLINT NOT NULL UNIQUE,
    nom     TEXT     NOT NULL UNIQUE
);

INSERT INTO section_modele (id, ordre, nom) VALUES
    (1,  1,  'Ouverture'),
    (2,  2,  'Kyrie'),
    (3,  3,  'Gloria'),
    (4,  4,  'Psaume'),
    (5,  5,  'Alléluia'),
    (6,  6,  'Credo'),
    (7,  7,  'Prières universelles'),
    (8,  8,  'Offertoire'),
    (9,  9,  'Sanctus'),
    (10, 10, 'Anamnèse'),
    (11, 11, 'Notre Père'),
    (12, 12, 'Agneau de Dieu'),
    (13, 13, 'Communion'),
    (14, 14, 'Envoi');
-- Le Préambule n'est pas une section : texte + image attachés à chaque messe.

-- ---------------------------------------------------------------
-- Bibliothèque de chants (ajout / modification / suppression)
-- ---------------------------------------------------------------
CREATE TABLE chant (
    id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    titre   TEXT NOT NULL,          -- sert à la recherche, jamais imprimé
    auteur  TEXT,                   -- idem
    notes   TEXT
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
    texte_libre         TEXT,                               -- Psaume, Prières univ., Credo abrégé...
    texte_diapos        TEXT,                               -- version complète pour les diapos (ex. Credo entier) ;
                                                            -- NULL = on utilise texte_libre
    afficher_diapos     BOOLEAN NOT NULL DEFAULT TRUE,      -- FALSE : « pas de dia »
    CONSTRAINT messe_section_position_uq UNIQUE (messe_id, position) DEFERRABLE INITIALLY DEFERRED,
    CHECK (num_nonnulls(chant_id, texte_libre) <= 1)        -- vide autorisé (section à remplir)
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
    CONSTRAINT messe_feuille_bloc_position_uq UNIQUE (messe_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- Brouillon du diaporama : une suite de diapositives
CREATE TABLE messe_diapo (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    messe_id    BIGINT   NOT NULL REFERENCES messe(id) ON DELETE CASCADE,
    position    SMALLINT NOT NULL,
    type        TEXT     NOT NULL CHECK (type IN ('image', 'vide', 'texte')),
    texte       TEXT,                 -- 'image' : préambule sous l'image ; 'vide' : NULL
    CONSTRAINT messe_diapo_position_uq UNIQUE (messe_id, position) DEFERRABLE INITIALLY DEFERRED,
    CHECK (type IN ('vide', 'image') OR texte IS NOT NULL)   -- l'image peut n'avoir aucun texte
);

-- Mises à jour du schéma pour une base déjà créée. Idempotent : peut être rejouée sans risque
-- (exécutée à chaque démarrage par scripts/init-db.ts).

-- 22/12/2026 : étiquettes simples, diapos par défaut, chant distinct pour le diaporama, liens des chants
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'section_modele' AND column_name = 'etiquette_simple') THEN
    ALTER TABLE section_modele ADD COLUMN etiquette_simple BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE section_modele ADD COLUMN afficher_diapos_defaut BOOLEAN NOT NULL DEFAULT TRUE;
    UPDATE section_modele SET etiquette_simple = TRUE
     WHERE nom IN ('Psaume', 'Alléluia', 'Credo', 'Prières universelles', 'Anamnèse', 'Notre Père');
    UPDATE section_modele SET afficher_diapos_defaut = FALSE WHERE nom = 'Alléluia';
  END IF;
END $$;

ALTER TABLE messe_section ADD COLUMN IF NOT EXISTS chant_diapos_id BIGINT REFERENCES chant(id) ON DELETE SET NULL;
ALTER TABLE chant ADD COLUMN IF NOT EXISTS url_ecoute TEXT;
ALTER TABLE chant ADD COLUMN IF NOT EXISTS url_partition TEXT;

-- 22/12/2026 (2) : filet simple dans un même chant, double entre deux chants
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'messe_feuille_bloc' AND column_name = 'separateur') THEN
    ALTER TABLE messe_feuille_bloc ADD COLUMN separateur TEXT NOT NULL DEFAULT 'double'
      CHECK (separateur IN ('simple', 'double'));
    -- brouillons existants : filet simple quand le bloc suivant appartient à la même section
    -- (étiquettes du type « Kyrie : couplet 1 : » puis « Kyrie : couplet 2 : »)
    UPDATE messe_feuille_bloc b SET separateur = 'simple'
      FROM (SELECT id, etiquette,
                   lead(etiquette) OVER (PARTITION BY messe_id ORDER BY position) AS suivante
              FROM messe_feuille_bloc) x
     WHERE b.id = x.id AND x.etiquette IS NOT NULL AND x.suivante IS NOT NULL
       AND split_part(x.etiquette, ' : ', 1) = split_part(x.suivante, ' : ', 1);
  END IF;
END $$;

-- 22/12/2026 (3) : canevas de messe
-- Canevas : modèles de messe (liste de sections). « Messe ordinaire » = les 14 sections de base.
-- Une nouvelle messe copie les sections d'un canevas ; on peut aussi enregistrer une messe comme canevas.
CREATE TABLE IF NOT EXISTS canevas (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nom        TEXT NOT NULL UNIQUE,
    par_defaut BOOLEAN NOT NULL DEFAULT FALSE      -- canevas utilisé si on n'en choisit pas ; non supprimable
);
CREATE UNIQUE INDEX IF NOT EXISTS canevas_defaut_uq ON canevas (par_defaut) WHERE par_defaut;

CREATE TABLE IF NOT EXISTS canevas_section (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    canevas_id        BIGINT   NOT NULL REFERENCES canevas(id) ON DELETE CASCADE,
    position          SMALLINT NOT NULL,
    nom               TEXT     NOT NULL,
    section_modele_id SMALLINT REFERENCES section_modele(id),   -- NULL = section libre
    afficher_diapos   BOOLEAN  NOT NULL DEFAULT TRUE,
    CONSTRAINT canevas_section_position_uq UNIQUE (canevas_id, position) DEFERRABLE INITIALLY DEFERRED
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM canevas) THEN
    INSERT INTO canevas (nom, par_defaut) VALUES ('Messe ordinaire', TRUE);
    INSERT INTO canevas_section (canevas_id, position, nom, section_modele_id, afficher_diapos)
      SELECT (SELECT id FROM canevas WHERE par_defaut), ordre, nom, id, afficher_diapos_defaut
        FROM section_modele ORDER BY ordre;
  END IF;
END $$;

-- 23/12/2026 : PDF insérables dans le diaporama
CREATE TABLE IF NOT EXISTS messe_pdf (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    messe_id   BIGINT  NOT NULL REFERENCES messe(id) ON DELETE CASCADE,
    nom        TEXT    NOT NULL,
    nb_pages   INTEGER NOT NULL,
    data       BYTEA   NOT NULL,
    cree_le    TIMESTAMPTZ NOT NULL DEFAULT now()
);
DO $$
DECLARE c record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'messe_diapo' AND column_name = 'pdf_id') THEN
    FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'messe_diapo'::regclass AND contype = 'c' LOOP
      EXECUTE format('ALTER TABLE messe_diapo DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE messe_diapo ADD COLUMN pdf_id BIGINT REFERENCES messe_pdf(id) ON DELETE CASCADE;
    ALTER TABLE messe_diapo ADD CONSTRAINT messe_diapo_type_ck CHECK (type IN ('image', 'vide', 'texte', 'pdf'));
    ALTER TABLE messe_diapo ADD CONSTRAINT messe_diapo_texte_ck CHECK (type IN ('vide', 'image', 'pdf') OR texte IS NOT NULL);
    ALTER TABLE messe_diapo ADD CONSTRAINT messe_diapo_pdf_ck CHECK ((type = 'pdf') = (pdf_id IS NOT NULL));
  END IF;
END $$;

-- 24/12/2026 : couplets à chanter par section (tableau mensuel)
ALTER TABLE messe_section ADD COLUMN IF NOT EXISTS couplets TEXT;

-- 25/12/2026 : chants importés / à vérifier
ALTER TABLE chant ADD COLUMN IF NOT EXISTS importe BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE chant ADD COLUMN IF NOT EXISTS a_verifier BOOLEAN NOT NULL DEFAULT FALSE;

-- 26/12/2026 : choix final Chant / Texte libre (les deux contenus sont conservés) et instantané du brouillon généré
ALTER TABLE messe_section ADD COLUMN IF NOT EXISTS utiliser_texte BOOLEAN;
ALTER TABLE messe ADD COLUMN IF NOT EXISTS genere_feuille JSONB;
ALTER TABLE messe ADD COLUMN IF NOT EXISTS genere_diapos JSONB;
-- un chant ET un texte libre peuvent désormais coexister (le choix final est `utiliser_texte`)
ALTER TABLE messe_section DROP CONSTRAINT IF EXISTS messe_section_check;

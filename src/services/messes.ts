import { pool, tx, type Db } from '../db';
import { HttpError, introuvable } from '../errors';
import { reinitialiserRetouches, sectionsRetouchees } from './brouillon';

export async function listerSectionsModele() {
  const { rows } = await pool.query('SELECT id, ordre, nom, etiquette_simple, afficher_diapos_defaut FROM section_modele ORDER BY ordre');
  return rows;
}

export async function listerMesses() {
  const { rows } = await pool.query(
    'SELECT id, titre, date_messe, brouillons_le, modifie_le FROM messe ORDER BY date_messe DESC, id DESC',
  );
  return rows;
}

export async function lireMesse(id: number, db: Db = pool) {
  const m = await db.query(
    `SELECT id, titre, date_messe, preambule, (image_data IS NOT NULL) AS a_une_image,
            brouillons_le, cree_le, modifie_le,
            EXISTS (SELECT 1 FROM messe_feuille_bloc WHERE messe_id = $1) AS a_brouillon_feuille,
            EXISTS (SELECT 1 FROM messe_diapo WHERE messe_id = $1) AS a_brouillon_diapos
       FROM messe WHERE id = $1`,
    [id],
  );
  if (!m.rows[0]) return null;
  const s = await db.query(
    `SELECT s.id, s.position, s.nom, s.section_modele_id, s.chant_id, c.titre AS chant_titre,
            c.url_ecoute AS chant_url_ecoute, c.url_partition AS chant_url_partition,
            s.chant_diapos_id, cd.titre AS chant_diapos_titre,
            s.texte_libre, s.texte_diapos, s.afficher_diapos, s.couplets, s.utiliser_texte
       FROM messe_section s
       LEFT JOIN chant c ON c.id = s.chant_id
       LEFT JOIN chant cd ON cd.id = s.chant_diapos_id
      WHERE s.messe_id = $1 ORDER BY s.position`,
    [id],
  );
  const retouchees = await sectionsRetouchees(id, s.rows, db);
  return {
    ...m.rows[0],
    sections: s.rows.map((x: { id: number }) => ({ ...x, retouche_feuille: retouchees.feuille.has(x.id), retouche_diapos: retouchees.diapos.has(x.id) })),
  };
}

interface NouvelleMesse {
  titre: string;
  date_messe: string;
  preambule?: string | null;
  avec_sections_modele: boolean;
  canevas_id?: number | null;
}

export async function creerMesse(input: NouvelleMesse) {
  return tx(async (c) => {
    const id = await insererMesse(c, input);
    return lireMesse(id, c);
  });
}

async function insererMesse(c: Db, input: NouvelleMesse): Promise<number> {
  {
    const r = await c.query('INSERT INTO messe (titre, date_messe, preambule) VALUES ($1,$2,$3) RETURNING id', [
      input.titre,
      input.date_messe,
      input.preambule ?? null,
    ]);
    const id: number = r.rows[0].id;
    if (input.avec_sections_modele) {
      // Sections copiées depuis le canevas choisi (par défaut : « Messe ordinaire »)
      const canevas = input.canevas_id
        ? (await c.query('SELECT id FROM canevas WHERE id = $1', [input.canevas_id])).rows[0]
        : (await c.query('SELECT id FROM canevas WHERE par_defaut')).rows[0];
      if (input.canevas_id && !canevas) throw introuvable('Canevas');
      if (canevas) {
        await c.query(
          `INSERT INTO messe_section (messe_id, position, nom, section_modele_id, afficher_diapos)
           SELECT $1, position, nom, section_modele_id, afficher_diapos
             FROM canevas_section WHERE canevas_id = $2 ORDER BY position`,
          [id, canevas.id],
        );
      } else {
        await c.query(
          `INSERT INTO messe_section (messe_id, position, nom, section_modele_id, afficher_diapos)
           SELECT $1, ordre, nom, id, afficher_diapos_defaut FROM section_modele ORDER BY ordre`,
          [id],
        );
      }
    }
    if (input.avec_sections_modele) await appliquerChantsFixes(c, id);
    return id;
  }
}

const normeTitre = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Chants imposés par défaut : Notre Père, Credo et Alléluia ont leur version « feuille de chant » (et celle du diaporama). */
const CHANTS_FIXES = [
  { section: 'notre pere', feuille: 'notre pere (feuille de chant)', diapos: 'notre pere' },
  { section: 'credo', feuille: 'credo (feuille de chant)', diapos: 'credo' },
  { section: 'alleluia', feuille: 'alleluia (feuille de chant)', diapos: null },
];

async function appliquerChantsFixes(c: Db, messeId: number) {
  const chants = (await c.query('SELECT id, titre FROM chant')).rows as { id: number; titre: string }[];
  const trouver = (t: string) => chants.find((x) => normeTitre(x.titre) === t)?.id ?? null;
  const secs = (await c.query('SELECT id, nom FROM messe_section WHERE messe_id = $1 AND chant_id IS NULL AND texte_libre IS NULL', [messeId])).rows as { id: number; nom: string }[];
  for (const f of CHANTS_FIXES) {
    const sec = secs.find((s) => normeTitre(s.nom) === f.section);
    const feuille = trouver(f.feuille);
    if (!sec || !feuille) continue;
    await c.query('UPDATE messe_section SET chant_id = $2, chant_diapos_id = $3 WHERE id = $1', [sec.id, feuille, f.diapos ? trouver(f.diapos) : null]);
  }
}

const norme = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export interface MesseLot {
  titre: string;
  date_messe: string;
  sections: { nom: string; chant_id?: number | null; texte_libre?: string | null; couplets?: string | null; afficher_diapos?: boolean }[];
}

/**
 * Crée plusieurs messes d'un coup (tableau mensuel), chacune avec le canevas indiqué (par défaut « Messe ordinaire »),
 * puis remplit les sections désignées par leur nom. Tout ou rien.
 */
export async function creerMessesEnLot(messes: MesseLot[], canevasId?: number | null) {
  return tx(async (c) => {
    const resultat: { id: number; titre: string; date_messe: string; non_placees: string[] }[] = [];
    for (const m of messes) {
      const id = await insererMesse(c, { titre: m.titre, date_messe: m.date_messe, avec_sections_modele: true, canevas_id: canevasId });
      const secs = (await c.query('SELECT id, nom FROM messe_section WHERE messe_id = $1', [id])).rows as { id: number; nom: string }[];
      const non_placees: string[] = [];
      for (const s of m.sections) {
        const cible = secs.find((x) => norme(x.nom) === norme(s.nom));
        if (!cible) {
          non_placees.push(s.nom);
          continue;
        }
        if (s.chant_id && s.texte_libre?.trim()) throw new HttpError(400, `Section « ${s.nom} » : un chant OU un texte libre, pas les deux`);
        await c.query('UPDATE messe_section SET chant_id = $2, texte_libre = $3, couplets = $4, afficher_diapos = COALESCE($5, afficher_diapos) WHERE id = $1', [
          cible.id,
          s.chant_id ?? null,
          s.texte_libre?.trim() ? s.texte_libre : null,
          s.chant_id ? (s.couplets ?? null) : null,
          s.afficher_diapos ?? null,
        ]);
      }
      resultat.push({ id, titre: m.titre, date_messe: m.date_messe, non_placees });
    }
    return resultat;
  });
}

/**
 * Copie les sections d'une messe (noms, ordre, chants, chant du diaporama, texte libre, diapos affichées).
 * Ne sont PAS copiés : l'image et le préambule (ils changent à chaque messe) ni les brouillons (à régénérer).
 */
export async function dupliquerMesse(sourceId: number, input: { titre: string; date_messe: string }) {
  return tx(async (c) => {
    if (!(await c.query('SELECT 1 FROM messe WHERE id = $1', [sourceId])).rowCount) throw introuvable('Messe');
    const r = await c.query('INSERT INTO messe (titre, date_messe) VALUES ($1,$2) RETURNING id', [input.titre, input.date_messe]);
    const id: number = r.rows[0].id;
    await c.query(
      `INSERT INTO messe_section (messe_id, position, nom, section_modele_id, chant_id, chant_diapos_id, texte_libre, texte_diapos, afficher_diapos, couplets, utiliser_texte)
       SELECT $1, position, nom, section_modele_id, chant_id, chant_diapos_id, texte_libre, texte_diapos, afficher_diapos, couplets, utiliser_texte
         FROM messe_section WHERE messe_id = $2 ORDER BY position`,
      [id, sourceId],
    );
    return lireMesse(id, c);
  });
}

export async function modifierMesse(
  id: number,
  input: { titre: string; date_messe: string; preambule?: string | null },
) {
  const r = await pool.query(
    'UPDATE messe SET titre=$2, date_messe=$3, preambule=$4, modifie_le=now() WHERE id=$1',
    [id, input.titre, input.date_messe, input.preambule ?? null],
  );
  if (!r.rowCount) throw introuvable('Messe');
  return lireMesse(id);
}

export async function supprimerMesse(id: number) {
  const r = await pool.query('DELETE FROM messe WHERE id = $1', [id]);
  if (!r.rowCount) throw introuvable('Messe');
}

export async function supprimerMesses(opts: { ids?: number[]; tous?: boolean }) {
  if (!opts.tous && !opts.ids?.length) throw new HttpError(400, 'Aucune messe désignée');
  const r = opts.tous ? await pool.query('DELETE FROM messe') : await pool.query('DELETE FROM messe WHERE id = ANY($1)', [opts.ids]);
  return { supprimees: r.rowCount ?? 0 };
}

async function verifierMesse(c: Db, id: number) {
  const r = await c.query('SELECT 1 FROM messe WHERE id = $1', [id]);
  if (!r.rowCount) throw introuvable('Messe');
}

async function renumeroter(c: Db, messeId: number) {
  await c.query(
    `UPDATE messe_section s SET position = r.rn
       FROM (SELECT id, row_number() OVER (ORDER BY position) AS rn
               FROM messe_section WHERE messe_id = $1) r
      WHERE s.id = r.id`,
    [messeId],
  );
}

const toucher = (c: Db, messeId: number) =>
  c.query('UPDATE messe SET modifie_le = now() WHERE id = $1', [messeId]);

export async function ajouterSection(
  messeId: number,
  input: {
    nom: string;
    section_modele_id?: number | null;
    chant_id?: number | null;
    chant_diapos_id?: number | null;
    texte_libre?: string | null;
    texte_diapos?: string | null;
    afficher_diapos?: boolean;
    couplets?: string | null;
    position?: number;
  },
) {
  if (input.chant_id && input.texte_libre) {
    throw new HttpError(400, 'Une section contient un chant OU un texte libre, pas les deux');
  }
  if (input.chant_diapos_id && !input.chant_id) {
    throw new HttpError(400, 'Un chant différent pour le diaporama suppose un chant pour la feuille de chant');
  }
  return tx(async (c) => {
    await verifierMesse(c, messeId);
    let afficher = input.afficher_diapos;
    if (afficher === undefined) {
      const modele = input.section_modele_id
        ? (await c.query('SELECT afficher_diapos_defaut FROM section_modele WHERE id = $1', [input.section_modele_id])).rows[0]
        : null;
      afficher = modele ? modele.afficher_diapos_defaut : true;
    }
    const max: number = (
      await c.query('SELECT COALESCE(max(position), 0) AS m FROM messe_section WHERE messe_id = $1', [messeId])
    ).rows[0].m;
    const pos = Math.min(input.position ?? max + 1, max + 1);
    await c.query('UPDATE messe_section SET position = position + 1 WHERE messe_id = $1 AND position >= $2', [
      messeId,
      pos,
    ]);
    const r = await c.query(
      `INSERT INTO messe_section (messe_id, position, nom, section_modele_id, chant_id, chant_diapos_id, texte_libre, texte_diapos, afficher_diapos, couplets)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        messeId,
        pos,
        input.nom,
        input.section_modele_id ?? null,
        input.chant_id ?? null,
        input.chant_id ? (input.chant_diapos_id ?? null) : null,
        input.texte_libre?.trim() ? input.texte_libre : null,
        input.texte_diapos?.trim() ? input.texte_diapos : null,
        afficher,
        input.couplets ?? null,
      ],
    );
    await toucher(c, messeId);
    return (await lireMesse(messeId, c))!.sections.find((s: { id: number }) => s.id === r.rows[0].id);
  });
}

export async function modifierSection(
  messeId: number,
  sectionId: number,
  patch: {
    nom?: string;
    chant_id?: number | null;
    chant_diapos_id?: number | null;
    texte_libre?: string | null;
    texte_diapos?: string | null;
    afficher_diapos?: boolean;
    couplets?: string | null;
    utiliser_texte?: boolean | null;
  },
) {
  return tx(async (c) => {
    const cur = (
      await c.query('SELECT * FROM messe_section WHERE id = $1 AND messe_id = $2', [sectionId, messeId])
    ).rows[0];
    if (!cur) throw introuvable('Section');
    let chantId: number | null = cur.chant_id;
    let texteLibre: string | null = cur.texte_libre;
    let chantDiaposId: number | null = cur.chant_diapos_id;
    if (patch.chant_diapos_id !== undefined) chantDiaposId = patch.chant_diapos_id;
    // le chant et le texte libre sont conservés tous les deux ; `utiliser_texte` dit lequel sert à la génération
    if (patch.chant_id !== undefined) chantId = patch.chant_id;
    if (patch.texte_libre !== undefined) texteLibre = patch.texte_libre?.trim() ? patch.texte_libre : null;
    if (!chantId) chantDiaposId = null; // le chant du diaporama n'a de sens qu'avec un chant de feuille
    if (patch.chant_diapos_id && !chantId) {
      throw new HttpError(400, 'Un chant différent pour le diaporama suppose un chant pour la feuille de chant');
    }
    await c.query(
      `UPDATE messe_section SET nom=$3, chant_id=$4, texte_libre=$5, texte_diapos=$6, afficher_diapos=$7, chant_diapos_id=$8, couplets=$9, utiliser_texte=$10
        WHERE id=$1 AND messe_id=$2`,
      [
        sectionId,
        messeId,
        patch.nom ?? cur.nom,
        chantId,
        texteLibre,
        patch.texte_diapos !== undefined ? (patch.texte_diapos?.trim() ? patch.texte_diapos : null) : cur.texte_diapos,
        patch.afficher_diapos ?? cur.afficher_diapos,
        chantDiaposId,
        patch.couplets !== undefined ? patch.couplets : cur.couplets,
        patch.utiliser_texte !== undefined ? patch.utiliser_texte : cur.utiliser_texte,
      ],
    );
    const nouveauMode = patch.utiliser_texte !== undefined ? patch.utiliser_texte : cur.utiliser_texte;
    if (chantId !== cur.chant_id || chantDiaposId !== cur.chant_diapos_id || nouveauMode !== cur.utiliser_texte) {
      await reinitialiserRetouches(messeId, { id: sectionId, nom: cur.nom }, c); // la retouche portait sur l'ancien contenu
    }
    await toucher(c, messeId);
    return (await lireMesse(messeId, c))!.sections.find((s: { id: number }) => s.id === sectionId);
  });
}

export async function supprimerSection(messeId: number, sectionId: number) {
  await tx(async (c) => {
    const r = await c.query('DELETE FROM messe_section WHERE id = $1 AND messe_id = $2', [sectionId, messeId]);
    if (!r.rowCount) throw introuvable('Section');
    await renumeroter(c, messeId);
    await toucher(c, messeId);
  });
}

export async function reordonnerSections(messeId: number, ids: number[]) {
  return tx(async (c) => {
    await verifierMesse(c, messeId);
    const existants: number[] = (
      await c.query('SELECT id FROM messe_section WHERE messe_id = $1', [messeId])
    ).rows.map((r) => r.id);
    const memeEnsemble =
      ids.length === existants.length && new Set(ids).size === ids.length && ids.every((i) => existants.includes(i));
    if (!memeEnsemble) throw new HttpError(400, 'La liste doit contenir exactement toutes les sections de la messe');
    for (const [i, id] of ids.entries()) {
      await c.query('UPDATE messe_section SET position = $3 WHERE id = $1 AND messe_id = $2', [id, messeId, i + 1]);
    }
    await toucher(c, messeId);
    return (await lireMesse(messeId, c))!.sections;
  });
}

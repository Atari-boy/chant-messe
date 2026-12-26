import { pool, tx, type Db } from '../db';
import { HttpError, introuvable } from '../errors';
import {
  construireFeuille,
  type Bloc,
  type OptionsFeuille,
  type PartieSource,
  type SectionSource,
} from '../domain/feuille';
import { filtrerSequence, parserCouplets } from '../domain/couplets';
import { reinitialiserDiapos, reinitialiserFeuille, sectionsRetoucheesDiapos, sectionsRetoucheesFeuille, type InstantaneDiapos } from '../domain/retouches';
import { construireDiapos, type Diapo, type MesseDiaposSource, type OptionsDiapos } from '../domain/diapos';

async function chargerSource(c: Db, messeId: number): Promise<MesseDiaposSource> {
  const m = (
    await c.query(
      'SELECT titre, date_messe, preambule, (image_data IS NOT NULL) AS a_image FROM messe WHERE id = $1',
      [messeId],
    )
  ).rows[0];
  if (!m) throw introuvable('Messe');

  const secs = (
    await c.query(
      `SELECT s.nom, s.chant_id, s.chant_diapos_id, s.texte_libre, s.texte_diapos, s.afficher_diapos, s.couplets, s.utiliser_texte, s.id,
              COALESCE(mo.etiquette_simple, FALSE) AS etiquette_simple
         FROM messe_section s LEFT JOIN section_modele mo ON mo.id = s.section_modele_id
        WHERE s.messe_id = $1 ORDER BY s.position`,
      [messeId],
    )
  ).rows;

  const chantIds = [...new Set(secs.flatMap((s) => [s.chant_id, s.chant_diapos_id]).filter((x): x is number => x != null))];
  const chants = new Map<number, NonNullable<SectionSource['chant']>>();
  if (chantIds.length) {
    const ch = await c.query('SELECT id, titre FROM chant WHERE id = ANY($1)', [chantIds]);
    const pa = await c.query('SELECT id, chant_id, type, numero, texte FROM chant_partie WHERE chant_id = ANY($1)', [chantIds]);
    const se = await c.query(
      'SELECT chant_id, partie_id FROM chant_sequence WHERE chant_id = ANY($1) ORDER BY chant_id, position',
      [chantIds],
    );
    for (const r of ch.rows) chants.set(r.id, { titre: r.titre, parties: [], sequence: [] });
    for (const r of pa.rows) {
      chants.get(r.chant_id)!.parties.push({ id: r.id, type: r.type, numero: r.numero, texte: r.texte } as PartieSource);
    }
    for (const r of se.rows) chants.get(r.chant_id)!.sequence.push(r.partie_id);
  }

  return {
    titre: m.titre,
    dateMesse: m.date_messe,
    preambule: m.preambule,
    aImage: m.a_image,
    sections: secs.map((s) => {
      const choisis = parserCouplets(s.couplets);
      const filtre = (ch: NonNullable<SectionSource['chant']> | null) => {
        if (!ch || !choisis) return ch;
        const type = new Map(ch.parties.map((p) => [p.id, p]));
        return { ...ch, sequence: filtrerSequence(ch.sequence.map((id) => type.get(id)!), choisis).map((p) => p.id) };
      };
      // choix final : texte (true), chant (false) ; NULL = ce qui est rempli (le chant l'emporte)
      const chantPrevu: boolean = s.utiliser_texte === false || (s.utiliser_texte == null && !!s.chant_id);
      return {
      id: s.id,
      nom: s.nom,
      texteLibre: s.utiliser_texte === true ? s.texte_libre : s.utiliser_texte === false ? null : s.chant_id ? null : s.texte_libre,
      texteDiapos: s.utiliser_texte === false ? null : s.texte_diapos,
      afficherDiapos: s.afficher_diapos,
      etiquetteSimple: s.etiquette_simple,
      chant: filtre(chantPrevu && s.chant_id ? (chants.get(s.chant_id) ?? null) : null),
      chantDiapos: filtre(chantPrevu && s.chant_diapos_id ? (chants.get(s.chant_diapos_id) ?? null) : null),
      };
    }),
  };
}

export async function lireBrouillonFeuille(messeId: number, db: Db = pool): Promise<Bloc[]> {
  const { rows } = await db.query(
    'SELECT style, etiquette, texte, separateur FROM messe_feuille_bloc WHERE messe_id = $1 ORDER BY position',
    [messeId],
  );
  return rows;
}

async function ecrireBlocs(c: Db, messeId: number, blocs: Bloc[]) {
  await c.query('DELETE FROM messe_feuille_bloc WHERE messe_id = $1', [messeId]);
  for (const [i, b] of blocs.entries()) {
    await c.query(
      'INSERT INTO messe_feuille_bloc (messe_id, position, style, etiquette, texte, separateur) VALUES ($1,$2,$3,$4,$5,$6)',
      [messeId, i + 1, b.style, b.etiquette || null, b.texte, b.separateur],
    );
  }
}

/** Génère (ou régénère) le brouillon de la feuille. Écrase les retouches manuelles :
 *  refusé si un brouillon existe déjà, sauf force = true. */
export async function genererBrouillonFeuille(messeId: number, force: boolean, options: OptionsFeuille = {}) {
  return tx(async (c) => {
    const source = await chargerSource(c, messeId);
    const existant = await c.query('SELECT 1 FROM messe_feuille_bloc WHERE messe_id = $1 LIMIT 1', [messeId]);
    if (existant.rowCount && !force) {
      throw new HttpError(
        409,
        'Un brouillon existe déjà : le régénérer écrasera vos modifications manuelles (ajouter ?force=true)',
      );
    }
    const { blocs, avertissements } = construireFeuille(source, options);
    await ecrireBlocs(c, messeId, blocs);
    await c.query('UPDATE messe SET brouillons_le = now(), modifie_le = now(), genere_feuille = $2 WHERE id = $1', [messeId, JSON.stringify(blocs)]);
    return { blocs, avertissements };
  });
}

export async function remplacerBrouillonFeuille(messeId: number, blocs: Bloc[]) {
  return tx(async (c) => {
    const m = await c.query('SELECT 1 FROM messe WHERE id = $1', [messeId]);
    if (!m.rowCount) throw introuvable('Messe');
    await ecrireBlocs(c, messeId, blocs);
    // modifie_le n'est volontairement pas touché : une retouche du brouillon ne le rend pas « périmé »
    return lireBrouillonFeuille(messeId, c);
  });
}

// ---------------------------------------------------------------
// Diaporama
// ---------------------------------------------------------------
export async function lireBrouillonDiapos(messeId: number, db: Db = pool): Promise<Diapo[]> {
  const { rows } = await db.query(
    `SELECT d.type, d.texte, d.pdf_id, p.nom AS pdf_nom, p.nb_pages AS pdf_nb_pages
       FROM messe_diapo d LEFT JOIN messe_pdf p ON p.id = d.pdf_id
      WHERE d.messe_id = $1 ORDER BY d.position`,
    [messeId],
  );
  return rows.map((r) => (r.type === 'pdf' ? r : { type: r.type, texte: r.texte }));
}

async function ecrireDiapos(c: Db, messeId: number, diapos: Diapo[]) {
  const pdfIds = [...new Set(diapos.flatMap((d) => (d.type === 'pdf' && d.pdf_id ? [d.pdf_id] : [])))];
  if (pdfIds.length) {
    const ok = await c.query('SELECT id FROM messe_pdf WHERE messe_id = $1 AND id = ANY($2::bigint[])', [messeId, pdfIds]);
    if (ok.rowCount !== pdfIds.length) throw new HttpError(400, 'Un PDF désigné n\'a pas été envoyé pour cette messe');
  }
  await c.query('DELETE FROM messe_diapo WHERE messe_id = $1', [messeId]);
  for (const [i, d] of diapos.entries()) {
    await c.query('INSERT INTO messe_diapo (messe_id, position, type, texte, pdf_id) VALUES ($1,$2,$3,$4,$5)', [
      messeId,
      i + 1,
      d.type,
      d.type === 'vide' || d.type === 'pdf' ? null : d.texte,
      d.type === 'pdf' ? d.pdf_id : null,
    ]);
  }
  // PDF envoyés mais n'apparaissant plus dans le brouillon : supprimés
  await c.query(
    `DELETE FROM messe_pdf WHERE messe_id = $1
        AND id NOT IN (SELECT pdf_id FROM messe_diapo WHERE messe_id = $1 AND pdf_id IS NOT NULL)`,
    [messeId],
  );
}

/** Génère (ou régénère) le brouillon du diaporama. Refusé s'il existe déjà, sauf force = true. */
export async function genererBrouillonDiapos(messeId: number, force: boolean, options: OptionsDiapos = {}) {
  return tx(async (c) => {
    const source = await chargerSource(c, messeId);
    const existant = await c.query('SELECT 1 FROM messe_diapo WHERE messe_id = $1 LIMIT 1', [messeId]);
    if (existant.rowCount && !force) {
      throw new HttpError(
        409,
        'Un brouillon existe déjà : le régénérer écrasera vos modifications manuelles (ajouter ?force=true)',
      );
    }
    const { diapos, avertissements, groupes } = construireDiapos(source, options);
    await ecrireDiapos(c, messeId, diapos);
    await c.query('UPDATE messe SET brouillons_le = now(), modifie_le = now(), genere_diapos = $2 WHERE id = $1', [messeId, JSON.stringify({ diapos, groupes })]);
    return { diapos, avertissements };
  });
}

export async function remplacerBrouillonDiapos(messeId: number, diapos: Diapo[]) {
  return tx(async (c) => {
    const m = await c.query('SELECT 1 FROM messe WHERE id = $1', [messeId]);
    if (!m.rowCount) throw introuvable('Messe');
    await ecrireDiapos(c, messeId, diapos);
    // modifie_le n'est volontairement pas touché : une retouche du brouillon ne le rend pas « périmé »
    return lireBrouillonDiapos(messeId, c);
  });
}

/** Sections dont le brouillon (feuille / diaporama) a été retouché depuis sa génération. */
export async function sectionsRetouchees(messeId: number, sections: { id: number; nom: string }[], db: Db = pool) {
  const m = (await db.query('SELECT genere_feuille, genere_diapos FROM messe WHERE id = $1', [messeId])).rows[0];
  const feuille = new Set<number>();
  const diapos = new Set<number>();
  if (m?.genere_feuille) {
    const actuel = await lireBrouillonFeuille(messeId, db);
    if (actuel.length) {
      const noms = sectionsRetoucheesFeuille(sections.map((s) => s.nom), m.genere_feuille as Bloc[], actuel);
      for (const s of sections) if (noms.has(s.nom)) feuille.add(s.id);
    }
  }
  if (m?.genere_diapos) {
    const actuel = await lireBrouillonDiapos(messeId, db);
    if (actuel.length) for (const id of sectionsRetoucheesDiapos(m.genere_diapos as InstantaneDiapos, actuel)) diapos.add(id);
  }
  return { feuille, diapos };
}

/**
 * Appelé quand on change ou retire le chant d'une section : la retouche portait sur l'ancien chant,
 * le badge « Chant retouché » est donc remis à zéro (les retouches des autres sections sont conservées).
 */
export async function reinitialiserRetouches(messeId: number, section: { id: number; nom: string }, db: Db = pool) {
  const m = (await db.query('SELECT genere_feuille, genere_diapos FROM messe WHERE id = $1', [messeId])).rows[0];
  if (m?.genere_feuille) {
    const actuel = await lireBrouillonFeuille(messeId, db);
    const nouveau = reinitialiserFeuille(section.nom, m.genere_feuille as Bloc[], actuel);
    await db.query('UPDATE messe SET genere_feuille = $2 WHERE id = $1', [messeId, JSON.stringify(nouveau)]);
  }
  if (m?.genere_diapos) {
    const actuel = await lireBrouillonDiapos(messeId, db);
    const nouveau = reinitialiserDiapos(section.id, m.genere_diapos as InstantaneDiapos, actuel);
    await db.query('UPDATE messe SET genere_diapos = $2 WHERE id = $1', [messeId, JSON.stringify(nouveau)]);
  }
}

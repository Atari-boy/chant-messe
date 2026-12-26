import { pool, tx, type Db } from '../db';
import { HttpError, introuvable } from '../errors';
import type { ChantInputT } from '../schemas';

const cleDe = (p: { id: number; type: string; numero: number | null }) =>
  p.type === 'refrain' ? 'refrain' : p.type === 'couplet' ? `c${p.numero}` : `a${p.id}`;

export async function listerChants(opts: { q?: string; section?: number; statut?: 'importe' | 'a_verifier'; limite?: number } = {}) {
  const params: unknown[] = [];
  const conditions: string[] = [];
  if (opts.q?.trim()) {
    params.push(`%${opts.q.trim()}%`);
    conditions.push(`(c.titre ILIKE $${params.length} OR c.auteur ILIKE $${params.length})`);
  }
  if (opts.section) {
    params.push(opts.section);
    conditions.push(
      `EXISTS (SELECT 1 FROM chant_section_habituelle h WHERE h.chant_id = c.id AND h.section_id = $${params.length})`,
    );
  }
  if (opts.statut === 'importe') conditions.push('c.importe');
  if (opts.statut === 'a_verifier') conditions.push('c.a_verifier');
  params.push(opts.limite ?? 200);
  const { rows } = await pool.query(
    `SELECT c.id, c.titre, c.auteur, c.url_ecoute, c.url_partition, c.importe, c.a_verifier,
            COALESCE((SELECT array_agg(h.section_id ORDER BY h.section_id)
                        FROM chant_section_habituelle h WHERE h.chant_id = c.id), '{}') AS sections_habituelles
       FROM chant c
      ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
      ORDER BY lower(c.titre), c.id
      LIMIT $${params.length}`,
    params,
  );
  return rows;
}

export async function lireChant(id: number, db: Db = pool) {
  const c = await db.query('SELECT id, titre, auteur, notes, url_ecoute, url_partition, importe, a_verifier FROM chant WHERE id = $1', [id]);
  const chant = c.rows[0];
  if (!chant) return null;
  // Requêtes en série : un client de transaction n'accepte pas les requêtes parallèles
  const p = await db.query('SELECT id, type, numero, texte FROM chant_partie WHERE chant_id = $1 ORDER BY id', [id]);
  const s = await db.query('SELECT partie_id FROM chant_sequence WHERE chant_id = $1 ORDER BY position', [id]);
  const h = await db.query('SELECT section_id FROM chant_section_habituelle WHERE chant_id = $1 ORDER BY section_id', [id]);
  const parties = p.rows.map((r) => ({ ...r, cle: cleDe(r) }));
  const cle = new Map<number, string>(parties.map((x) => [x.id, x.cle]));
  return {
    ...chant,
    parties,
    sequence: s.rows.map((r) => cle.get(r.partie_id)),
    sections_habituelles: h.rows.map((r) => r.section_id),
  };
}

async function ecrireContenu(db: Db, chantId: number, input: ChantInputT) {
  const idParCle = new Map<string, number>();
  for (const p of input.parties) {
    const r = await db.query(
      'INSERT INTO chant_partie (chant_id, type, numero, texte) VALUES ($1,$2,$3,$4) RETURNING id',
      [chantId, p.type, p.type === 'couplet' ? p.numero : null, p.texte],
    );
    idParCle.set(p.cle, r.rows[0].id);
  }
  for (const [i, cle] of input.sequence.entries()) {
    await db.query('INSERT INTO chant_sequence (chant_id, position, partie_id) VALUES ($1,$2,$3)', [
      chantId,
      i + 1,
      idParCle.get(cle),
    ]);
  }
  for (const sid of new Set(input.sections_habituelles)) {
    await db.query('INSERT INTO chant_section_habituelle (chant_id, section_id) VALUES ($1,$2)', [chantId, sid]);
  }
}

export async function creerChant(input: ChantInputT) {
  return tx(async (c) => {
    const r = await c.query('INSERT INTO chant (titre, auteur, notes, url_ecoute, url_partition, importe, a_verifier) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [
      input.titre,
      input.auteur ?? null,
      input.notes ?? null,
      input.url_ecoute ?? null,
      input.url_partition ?? null,
      input.importe ?? false,
      input.importe ? (input.a_verifier ?? false) : false,
    ]);
    const id: number = r.rows[0].id;
    await ecrireContenu(c, id, input);
    return lireChant(id, c);
  });
}

export async function modifierChant(id: number, input: ChantInputT) {
  return tx(async (c) => {
    const r = await c.query('UPDATE chant SET titre=$2, auteur=$3, notes=$4, url_ecoute=$5, url_partition=$6 WHERE id=$1', [
      id,
      input.titre,
      input.auteur ?? null,
      input.notes ?? null,
      input.url_ecoute ?? null,
      input.url_partition ?? null,
    ]);
    if (!r.rowCount) throw introuvable('Chant');
    // Remplacement complet du contenu (la séquence part avec les parties, en cascade)
    await c.query('DELETE FROM chant_partie WHERE chant_id = $1', [id]);
    await c.query('DELETE FROM chant_section_habituelle WHERE chant_id = $1', [id]);
    await ecrireContenu(c, id, input);
    return lireChant(id, c);
  });
}

export async function utilisationsChant(id: number) {
  const { rows } = await pool.query(
    `SELECT m.id AS messe_id, m.titre, m.date_messe,
            s.nom || CASE WHEN s.chant_id = $1 THEN '' ELSE ' (diaporama)' END AS section
       FROM messe_section s JOIN messe m ON m.id = s.messe_id
      WHERE s.chant_id = $1 OR s.chant_diapos_id = $1
      ORDER BY m.date_messe DESC, s.position`,
    [id],
  );
  return rows;
}

/** Supprime un chant. S'il est utilisé dans des messes, refuse sauf si force = true
 *  (les sections concernées deviennent vides ; les brouillons déjà générés restent intacts). */
export async function supprimerChant(id: number, force: boolean) {
  const utilisations = await utilisationsChant(id);
  if (utilisations.length && !force) {
    throw new HttpError(409, 'Ce chant est utilisé dans des messes', { utilisations });
  }
  const r = await pool.query('DELETE FROM chant WHERE id = $1', [id]);
  if (!r.rowCount) throw introuvable('Chant');
  return { supprime: true, sections_videes: utilisations.length };
}

export async function marquerVerifie(id: number, aVerifier: boolean) {
  const r = await pool.query('UPDATE chant SET a_verifier = $2 WHERE id = $1', [id, aVerifier]);
  if (!r.rowCount) throw introuvable('Chant');
  return lireChant(id);
}

/** Suppression en lot : des chants précis, ou tous. Refus (409) si certains sont utilisés, sauf force. */
export async function supprimerChants(opts: { ids?: number[]; tous?: boolean; force?: boolean }) {
  if (!opts.tous && !opts.ids?.length) throw new HttpError(400, 'Aucun chant désigné');
  const filtre = opts.tous ? '' : 'WHERE id = ANY($1)';
  const params = opts.tous ? [] : [opts.ids];
  const utilises = await pool.query(
    `SELECT count(*)::int AS n FROM chant c ${opts.tous ? 'WHERE' : 'WHERE c.id = ANY($1) AND'}
       EXISTS (SELECT 1 FROM messe_section s WHERE s.chant_id = c.id OR s.chant_diapos_id = c.id)`,
    params,
  );
  const nUtilises: number = utilises.rows[0].n;
  if (nUtilises && !opts.force) throw new HttpError(409, 'Certains chants sont utilisés dans des messes', { chants_utilises: nUtilises });
  const r = await pool.query(`DELETE FROM chant ${filtre}`, params);
  return { supprimes: r.rowCount ?? 0, utilises: nUtilises };
}

// ---------------------------------------------------------------
// Sauvegarde de sécurité, restauration, duplication
// ---------------------------------------------------------------
const FORMAT_SAUVEGARDE = 'chants-messe-sauvegarde';
const cleTitre = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

export interface ChantSauvegarde {
  titre: string;
  auteur: string | null;
  notes: string | null;
  url_ecoute: string | null;
  url_partition: string | null;
  importe: boolean;
  a_verifier: boolean;
  parties: { cle: string; type: 'couplet' | 'refrain' | 'autre'; numero: number | null; texte: string }[];
  sequence: string[];
  /** Noms des sections (et non leurs numéros) : la sauvegarde reste valable d'une installation à l'autre. */
  sections_habituelles: string[];
}

export async function sauvegarderChants(opts: { ids?: number[]; tous?: boolean }) {
  if (!opts.tous && !opts.ids?.length) throw new HttpError(400, 'Aucun chant désigné');
  const noms = new Map<number, string>((await pool.query('SELECT id, nom FROM section_modele')).rows.map((r) => [r.id, r.nom]));
  const ids: number[] = opts.tous
    ? (await pool.query('SELECT id FROM chant ORDER BY lower(titre), id')).rows.map((r) => r.id)
    : [...new Set(opts.ids!)];
  const chants: ChantSauvegarde[] = [];
  for (const id of ids) {
    const c = await lireChant(id);
    if (!c) continue;
    chants.push({
      titre: c.titre,
      auteur: c.auteur,
      notes: c.notes,
      url_ecoute: c.url_ecoute,
      url_partition: c.url_partition,
      importe: c.importe,
      a_verifier: c.a_verifier,
      parties: c.parties.map((p: { cle: string; type: 'couplet' | 'refrain' | 'autre'; numero: number | null; texte: string }) => ({
        cle: p.cle, type: p.type, numero: p.numero, texte: p.texte,
      })),
      sequence: c.sequence as string[],
      sections_habituelles: c.sections_habituelles.map((s: number) => noms.get(s)).filter((n: string | undefined): n is string => !!n),
    });
  }
  return { format: FORMAT_SAUVEGARDE, version: 1, exporte_le: new Date().toISOString(), nombre: chants.length, chants };
}

/**
 * Restaure une sauvegarde.
 *  - « fusion » : la bibliothèque existante est conservée ; un chant de même titre (accents et casse ignorés) n'est pas recréé.
 *  - « remplacement » : tous les chants existants sont supprimés (les sections de messes qui les utilisaient sont vidées),
 *    puis ceux de la sauvegarde sont créés. Tout ou rien.
 */
export async function restaurerChants(mode: 'fusion' | 'remplacement', fichier: unknown, valider: (c: unknown) => ChantInputT) {
  const f = fichier as { format?: string; chants?: unknown[] };
  if (!f || f.format !== FORMAT_SAUVEGARDE || !Array.isArray(f.chants)) {
    throw new HttpError(400, 'Ce fichier n\'est pas une sauvegarde de chants de cette application.');
  }
  const ids = new Map<string, number>((await pool.query('SELECT id, nom FROM section_modele')).rows.map((r) => [r.nom as string, r.id as number]));
  const aCreer: (ChantInputT & { importe?: boolean })[] = [];
  for (const [i, brut] of f.chants.entries()) {
    const b = brut as Partial<ChantSauvegarde>;
    try {
      aCreer.push(
        valider({
          ...b,
          sections_habituelles: (b.sections_habituelles ?? []).map((n) => ids.get(n)).filter((x): x is number => x != null),
        }),
      );
    } catch (e) {
      throw new HttpError(400, `Chant n° ${i + 1} (« ${b.titre ?? '?'} ») invalide dans la sauvegarde : ${(e as Error).message}`);
    }
  }
  return tx(async (c) => {
    let supprimes = 0;
    if (mode === 'remplacement') supprimes = (await c.query('DELETE FROM chant')).rowCount ?? 0;
    const existants = new Set((await c.query('SELECT titre FROM chant')).rows.map((r) => cleTitre(r.titre)));
    const ignores: string[] = [];
    let ajoutes = 0;
    for (const chant of aCreer) {
      const cle = cleTitre(chant.titre);
      if (existants.has(cle)) {
        ignores.push(chant.titre);
        continue;
      }
      existants.add(cle);
      const r = await c.query('INSERT INTO chant (titre, auteur, notes, url_ecoute, url_partition, importe, a_verifier) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [
        chant.titre, chant.auteur ?? null, chant.notes ?? null, chant.url_ecoute ?? null, chant.url_partition ?? null,
        chant.importe ?? false, chant.importe ? (chant.a_verifier ?? false) : false,
      ]);
      await ecrireContenu(c, r.rows[0].id, chant);
      ajoutes++;
    }
    return { mode, ajoutes, ignores, supprimes };
  });
}

/** Copie d'un chant, intitulée « Titre (copie) » (« (copie 2) »… si ce titre existe déjà). */
export async function dupliquerChant(id: number) {
  const src = await lireChant(id);
  if (!src) throw introuvable('Chant');
  const existants = new Set((await pool.query('SELECT titre FROM chant')).rows.map((r) => cleTitre(r.titre)));
  let titre = `${src.titre} (copie)`;
  for (let n = 2; existants.has(cleTitre(titre)); n++) titre = `${src.titre} (copie ${n})`;
  return creerChant({
    titre,
    auteur: src.auteur,
    notes: src.notes,
    url_ecoute: src.url_ecoute,
    url_partition: src.url_partition,
    parties: src.parties.map((p: { cle: string; type: 'couplet' | 'refrain' | 'autre'; numero: number | null; texte: string }) => ({ cle: p.cle, type: p.type, numero: p.numero, texte: p.texte })),
    sequence: src.sequence as string[],
    sections_habituelles: src.sections_habituelles,
  });
}

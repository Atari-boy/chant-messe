import { pool, tx } from '../db';
import { HttpError, introuvable } from '../errors';

export async function listerCanevas() {
  const { rows } = await pool.query(
    `SELECT c.id, c.nom, c.par_defaut,
            COALESCE(json_agg(json_build_object('nom', s.nom, 'afficher_diapos', s.afficher_diapos)
                              ORDER BY s.position) FILTER (WHERE s.id IS NOT NULL), '[]') AS sections
       FROM canevas c LEFT JOIN canevas_section s ON s.canevas_id = c.id
      GROUP BY c.id ORDER BY c.par_defaut DESC, lower(c.nom)`,
  );
  return rows.map((r) => ({ ...r, nb_sections: r.sections.length }));
}

/** Enregistre les sections d'une messe (noms, ordre, affichage sur les diapos — pas les chants) comme canevas. */
export async function creerCanevasDepuisMesse(input: { nom: string; messe_id: number; remplacer: boolean }) {
  return tx(async (c) => {
    const sections = (
      await c.query(
        `SELECT nom, section_modele_id, afficher_diapos FROM messe_section WHERE messe_id = $1 ORDER BY position`,
        [input.messe_id],
      )
    ).rows;
    const m = await c.query('SELECT 1 FROM messe WHERE id = $1', [input.messe_id]);
    if (!m.rowCount) throw introuvable('Messe');
    if (!sections.length) throw new HttpError(400, 'Cette messe n\'a aucune section : rien à enregistrer comme canevas');

    let id: number;
    const existant = (await c.query('SELECT id FROM canevas WHERE lower(nom) = lower($1)', [input.nom])).rows[0];
    if (existant) {
      if (!input.remplacer) {
        throw new HttpError(409, `Un canevas « ${input.nom} » existe déjà`, { existe: true });
      }
      id = existant.id;
      await c.query('DELETE FROM canevas_section WHERE canevas_id = $1', [id]);
    } else {
      id = (await c.query('INSERT INTO canevas (nom) VALUES ($1) RETURNING id', [input.nom])).rows[0].id;
    }
    for (const [i, s] of sections.entries()) {
      await c.query(
        'INSERT INTO canevas_section (canevas_id, position, nom, section_modele_id, afficher_diapos) VALUES ($1,$2,$3,$4,$5)',
        [id, i + 1, s.nom, s.section_modele_id, s.afficher_diapos],
      );
    }
    return { id, nom: input.nom, nb_sections: sections.length, remplace: !!existant };
  });
}

export async function renommerCanevas(id: number, nom: string) {
  const doublon = await pool.query('SELECT 1 FROM canevas WHERE lower(nom) = lower($1) AND id <> $2', [nom, id]);
  if (doublon.rowCount) throw new HttpError(409, `Un canevas « ${nom} » existe déjà`);
  const r = await pool.query('UPDATE canevas SET nom = $2 WHERE id = $1 RETURNING id, nom, par_defaut', [id, nom]);
  if (!r.rows[0]) throw introuvable('Canevas');
  return r.rows[0];
}

export async function supprimerCanevas(id: number) {
  const c = (await pool.query('SELECT par_defaut FROM canevas WHERE id = $1', [id])).rows[0];
  if (!c) throw introuvable('Canevas');
  if (c.par_defaut) throw new HttpError(409, 'Le canevas par défaut ne peut pas être supprimé');
  await pool.query('DELETE FROM canevas WHERE id = $1', [id]);
}

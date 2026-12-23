import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BrouillonDiaposInput, GenerationDiaposOptions, IdParam } from '../schemas';
import { HttpError, introuvable } from '../errors';
import { pool } from '../db';
import { formaterDate } from '../domain/feuille';
import { genererBrouillonDiapos, lireBrouillonDiapos, remplacerBrouillonDiapos } from '../services/brouillon';
import { genererDiaposPdf } from '../pdf/diapos';
import { compterPages } from '../pdf/fusion';
import { enteteFichier, nomFichierDiapos } from './feuille';

const TAILLE_MAX_IMAGE = 1_048_576; // 1 Mo : redimensionner côté interface avant l'envoi
const TAILLE_MAX_PDF = 15 * 1_048_576; // 15 Mo par PDF inséré

const typeImage = (b: Buffer): 'image/jpeg' | 'image/png' | null => {
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  return null;
};

export async function diaposRoutes(app: FastifyInstance) {
  // Corps binaire pour l'envoi d'image (JPEG ou PNG, 1 Mo maximum)
  app.addContentTypeParser(['image/jpeg', 'image/png'], { parseAs: 'buffer', bodyLimit: TAILLE_MAX_IMAGE }, (_req, body, done) =>
    done(null, body),
  );

  // PDF à insérer dans le diaporama (corps binaire, 15 Mo maximum)
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: TAILLE_MAX_PDF }, (_req, body, done) =>
    done(null, body),
  );

  app.post('/api/messes/:id/pdfs', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const { nom } = z.object({ nom: z.string().trim().max(200).optional() }).parse(req.query);
    const data = req.body;
    if (!Buffer.isBuffer(data)) throw new HttpError(415, 'Envoyer le fichier brut avec Content-Type application/pdf');
    let nbPages: number;
    try {
      nbPages = await compterPages(data);
    } catch (e) {
      const msg = (e as Error).message;
      throw new HttpError(400, /encrypt|chiffr/i.test(msg) ? 'Ce PDF est protégé par un mot de passe' : `PDF illisible : ${msg}`);
    }
    const nomPropre = (nom || 'document.pdf').replace(/[\\/\u0000-\u001f]/g, ' ').trim() || 'document.pdf';
    const m = await pool.query('SELECT 1 FROM messe WHERE id = $1', [id]);
    if (!m.rowCount) throw introuvable('Messe');
    const r = await pool.query(
      'INSERT INTO messe_pdf (messe_id, nom, nb_pages, data) VALUES ($1,$2,$3,$4) RETURNING id',
      [id, nomPropre, nbPages, data],
    );
    return reply.code(201).send({ id: r.rows[0].id, nom: nomPropre, nb_pages: nbPages, octets: data.length });
  });

  app.get('/api/messes/:id/pdfs/:pdfId', async (req, reply) => {
    const { id, pdfId } = z.object({ id: z.coerce.number().int().positive(), pdfId: z.coerce.number().int().positive() }).parse(req.params);
    const r = (await pool.query('SELECT nom, data FROM messe_pdf WHERE id = $1 AND messe_id = $2', [pdfId, id])).rows[0];
    if (!r) throw introuvable('PDF');
    return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', enteteFichier(r.nom.replace(/\.pdf$/i, ''))).send(r.data);
  });

  app.put('/api/messes/:id/image', async (req) => {
    const { id } = IdParam.parse(req.params);
    const data = req.body;
    if (!Buffer.isBuffer(data)) throw new HttpError(415, 'Envoyer le fichier brut avec Content-Type image/jpeg ou image/png');
    const mime = typeImage(data);
    if (!mime) throw new HttpError(400, 'Le fichier n\'est ni un JPEG ni un PNG valide');
    const r = await pool.query(
      'UPDATE messe SET image_data = $2, image_mime = $3, modifie_le = now() WHERE id = $1',
      [id, data, mime],
    );
    if (!r.rowCount) throw introuvable('Messe');
    return { a_une_image: true, mime, octets: data.length };
  });

  app.get('/api/messes/:id/image', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const r = (await pool.query('SELECT image_data, image_mime FROM messe WHERE id = $1', [id])).rows[0];
    if (!r?.image_data) throw introuvable('Image');
    return reply.header('Content-Type', r.image_mime).send(r.image_data);
  });

  app.delete('/api/messes/:id/image', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    await pool.query('UPDATE messe SET image_data = NULL, image_mime = NULL, modifie_le = now() WHERE id = $1', [id]);
    return reply.code(204).send();
  });

  app.post('/api/messes/:id/diapos/brouillon', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { force } = z.object({ force: z.enum(['true', 'false']).optional() }).parse(req.query);
    const options = GenerationDiaposOptions.parse(req.body ?? {});
    return genererBrouillonDiapos(id, force === 'true', { maxLignes: options.max_lignes });
  });

  app.get('/api/messes/:id/diapos/brouillon', async (req) => {
    const { id } = IdParam.parse(req.params);
    const diapos = await lireBrouillonDiapos(id);
    if (!diapos.length) throw introuvable('Brouillon du diaporama');
    return { diapos };
  });

  app.put('/api/messes/:id/diapos/brouillon', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { diapos } = BrouillonDiaposInput.parse(req.body);
    return {
      diapos: await remplacerBrouillonDiapos(
        id,
        diapos.map((d) => ({ type: d.type, texte: d.texte ?? null, pdf_id: d.pdf_id ?? null })),
      ),
    };
  });

  app.get('/api/messes/:id/diapos.pdf', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const m = (await pool.query('SELECT titre, date_messe, image_data FROM messe WHERE id = $1', [id])).rows[0];
    if (!m) throw introuvable('Messe');
    const diapos = await lireBrouillonDiapos(id);
    if (!diapos.length) {
      throw new HttpError(409, 'Aucun brouillon : générez-le d\'abord (POST /api/messes/:id/diapos/brouillon)');
    }
    const ids = diapos.flatMap((d) => (d.type === 'pdf' && d.pdf_id ? [d.pdf_id] : []));
    const pdfs = new Map<number, Buffer>();
    if (ids.length) {
      const r = await pool.query('SELECT id, data FROM messe_pdf WHERE messe_id = $1 AND id = ANY($2::bigint[])', [id, ids]);
      for (const row of r.rows) pdfs.set(row.id, row.data);
    }
    const pdf = await genererDiaposPdf(`${m.titre} ${formaterDate(m.date_messe)}`, diapos, m.image_data ?? null, {}, pdfs);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', enteteFichier(nomFichierDiapos(m.titre, m.date_messe)))
      .send(pdf);
  });
}

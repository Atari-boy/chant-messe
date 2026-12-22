import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BrouillonInput, GenerationOptions, IdParam } from '../schemas';
import { HttpError, introuvable } from '../errors';
import { pool } from '../db';
import { formaterDate } from '../domain/feuille';
import { genererBrouillonFeuille, lireBrouillonFeuille, remplacerBrouillonFeuille } from '../services/brouillon';
import { genererFeuillePdf } from '../pdf/feuille';

const nomFichier = (titre: string, date: string) =>
  `${titre} ${formaterDate(date).replace(/\//g, '-')}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .trim()
    .replace(/\s+/g, '_') || 'feuille';

export async function feuilleRoutes(app: FastifyInstance) {
  // Génère (ou régénère) le brouillon à partir des sections de la messe
  app.post('/api/messes/:id/feuille/brouillon', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { force } = z.object({ force: z.enum(['true', 'false']).optional() }).parse(req.query);
    const options = GenerationOptions.parse(req.body ?? {});
    return genererBrouillonFeuille(id, force === 'true', { repeterRefrain: options.repeter_refrain });
  });

  app.get('/api/messes/:id/feuille/brouillon', async (req) => {
    const { id } = IdParam.parse(req.params);
    const blocs = await lireBrouillonFeuille(id);
    if (!blocs.length) throw introuvable('Brouillon de la feuille');
    return { blocs };
  });

  // Remplace tout le brouillon (retouches manuelles : texte, ordre, ajout/suppression de blocs)
  app.put('/api/messes/:id/feuille/brouillon', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { blocs } = BrouillonInput.parse(req.body);
    return { blocs: await remplacerBrouillonFeuille(id, blocs.map((b) => ({ ...b, etiquette: b.etiquette ?? null }))) };
  });

  // PDF généré à la volée à partir du brouillon
  app.get('/api/messes/:id/feuille.pdf', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const m = (await pool.query('SELECT titre, date_messe FROM messe WHERE id = $1', [id])).rows[0];
    if (!m) throw introuvable('Messe');
    const blocs = await lireBrouillonFeuille(id);
    if (!blocs.length) {
      throw new HttpError(409, 'Aucun brouillon : générez-le d\'abord (POST /api/messes/:id/feuille/brouillon)');
    }
    const pdf = await genererFeuillePdf(`${m.titre} ${formaterDate(m.date_messe)}`, blocs);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `inline; filename="${nomFichier(m.titre, m.date_messe)}.pdf"`)
      .send(pdf);
  });
}

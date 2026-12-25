import type { FastifyInstance } from 'fastify';
import { HttpError } from '../errors';
import { interpreterTableau } from '../import/parse-tableau';
import { extraireGrille } from '../import/tableau-pdf';

const TAILLE_MAX = 5 * 1024 * 1024;

export async function tableauxRoutes(app: FastifyInstance) {
  app.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: TAILLE_MAX }, (_req, body, done) => done(null, body));

  // Lit un tableau mensuel (PDF) et renvoie son contenu structuré. Rien n'est enregistré.
  app.post('/api/tableaux/analyser', async (req) => {
    const pdf = req.body as Buffer;
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new HttpError(400, 'Envoyez un fichier PDF (Content-Type: application/pdf).');
    }
    try {
      return interpreterTableau(await extraireGrille(new Uint8Array(pdf)));
    } catch (e) {
      throw new HttpError(422, `Tableau illisible : ${(e as Error).message}`);
    }
  });
}

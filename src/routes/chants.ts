import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ChantInput, IdParam, Suppression } from '../schemas';
import { introuvable } from '../errors';
import { creerChant, dupliquerChant, lireChant, listerChants, marquerVerifie, restaurerChants, sauvegarderChants, modifierChant, supprimerChant, supprimerChants, utilisationsChant } from '../services/chants';

export async function chantsRoutes(app: FastifyInstance) {
  app.get('/api/chants', async (req) => {
    const q = z
      .object({
        q: z.string().optional(),
        section: z.coerce.number().int().positive().optional(),
        statut: z.enum(['importe', 'a_verifier']).optional(),
        limite: z.coerce.number().int().min(1).max(1000).optional(),
      })
      .parse(req.query);
    return listerChants(q);
  });

  app.get('/api/chants/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    const chant = await lireChant(id);
    if (!chant) throw introuvable('Chant');
    return chant;
  });

  app.get('/api/chants/:id/utilisations', async (req) => {
    const { id } = IdParam.parse(req.params);
    return utilisationsChant(id);
  });

  app.post('/api/chants', async (req, reply) => {
    const chant = await creerChant(ChantInput.parse(req.body));
    return reply.code(201).send(chant);
  });

  app.put('/api/chants/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    return modifierChant(id, ChantInput.parse(req.body));
  });

  app.patch('/api/chants/:id/verification', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { a_verifier } = z.object({ a_verifier: z.boolean() }).parse(req.body);
    return marquerVerifie(id, a_verifier);
  });

  // Sauvegarde de sécurité : renvoie un fichier JSON à conserver sur le disque local
  app.post('/api/chants/sauvegarde', async (req, reply) => {
    const r = await sauvegarderChants(Suppression.parse(req.body));
    const nom = `Sauvegarde chants ${new Date().toISOString().slice(0, 10)}`;
    return reply
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${nom}.json"; filename*=UTF-8''${encodeURIComponent(nom)}.json`)
      .send(JSON.stringify(r));
  });

  app.post('/api/chants/restauration', { bodyLimit: 50 * 1024 * 1024 }, async (req) => {
    const { mode, sauvegarde } = z.object({ mode: z.enum(['fusion', 'remplacement']), sauvegarde: z.unknown() }).parse(req.body);
    return restaurerChants(mode, sauvegarde, (c) => ChantInput.parse(c));
  });

  app.post('/api/chants/:id/dupliquer', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    return reply.code(201).send(await dupliquerChant(id));
  });

  app.post('/api/chants/suppression', async (req) => supprimerChants(Suppression.parse(req.body)));

  app.delete('/api/chants/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    const { force } = z.object({ force: z.enum(['true', 'false']).optional() }).parse(req.query);
    return supprimerChant(id, force === 'true');
  });
}

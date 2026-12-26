import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { construireTableau } from '../domain/tableau-mensuel';
import { genererTableauPdf } from '../pdf/tableau';
import { enteteFichier } from './feuille';
import { IdParam, IdSectionParam, MesseCreation, MesseDuplication, MesseInput, MessesLot, Suppression, OrdreSections, SectionCreation, SectionModif } from '../schemas';
import { introuvable } from '../errors';
import {
  ajouterSection,
  creerMesse,
  creerMessesEnLot,
  supprimerMesses,
  dupliquerMesse,
  lireMesse,
  listerMesses,
  listerSectionsModele,
  modifierMesse,
  modifierSection,
  reordonnerSections,
  supprimerMesse,
  supprimerSection,
} from '../services/messes';

export async function messesRoutes(app: FastifyInstance) {
  // Tableau mensuel (PDF) des messes choisies — l'inverse de l'import d'un tableau
  app.post('/api/messes/tableau.pdf', async (req, reply) => {
    const { ids } = z.object({ ids: z.array(z.number().int().positive()).min(1).max(60) }).parse(req.body);
    const messes = [];
    for (const id of new Set(ids)) {
      const m = await lireMesse(id);
      if (!m) throw introuvable('Messe');
      messes.push(m);
    }
    const t = construireTableau(messes);
    const pdf = await genererTableauPdf(t);
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', enteteFichier(t.titre.replace('Chants des week-ends de ', 'Grille ').toLowerCase().replace(/^grille/, 'Grille')))
      .send(pdf);
  });

  app.get('/api/sections-modele', async () => listerSectionsModele());

  app.get('/api/messes', async () => listerMesses());

  app.post('/api/messes', async (req, reply) => {
    const messe = await creerMesse(MesseCreation.parse(req.body));
    return reply.code(201).send(messe);
  });

  app.post('/api/messes/suppression', async (req) => supprimerMesses(Suppression.parse(req.body)));

  app.post('/api/messes/lot', async (req, reply) => {
    const { messes, canevas_id } = MessesLot.parse(req.body);
    return reply.code(201).send(await creerMessesEnLot(messes, canevas_id));
  });

  app.post('/api/messes/:id/dupliquer', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    return reply.code(201).send(await dupliquerMesse(id, MesseDuplication.parse(req.body)));
  });

  app.get('/api/messes/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    const messe = await lireMesse(id);
    if (!messe) throw introuvable('Messe');
    return messe;
  });

  app.put('/api/messes/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    return modifierMesse(id, MesseInput.parse(req.body));
  });

  app.delete('/api/messes/:id', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    await supprimerMesse(id);
    return reply.code(204).send();
  });

  // --- Sections d'une messe ---
  app.post('/api/messes/:id/sections', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    const section = await ajouterSection(id, SectionCreation.parse(req.body));
    return reply.code(201).send(section);
  });

  app.put('/api/messes/:id/sections/ordre', async (req) => {
    const { id } = IdParam.parse(req.params);
    return reordonnerSections(id, OrdreSections.parse(req.body).ids);
  });

  app.patch('/api/messes/:id/sections/:sid', async (req) => {
    const { id, sid } = IdSectionParam.parse(req.params);
    return modifierSection(id, sid, SectionModif.parse(req.body));
  });

  app.delete('/api/messes/:id/sections/:sid', async (req, reply) => {
    const { id, sid } = IdSectionParam.parse(req.params);
    await supprimerSection(id, sid);
    return reply.code(204).send();
  });
}

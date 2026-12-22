import type { FastifyInstance } from 'fastify';
import { CanevasCreation, CanevasRenommage, IdParam } from '../schemas';
import { creerCanevasDepuisMesse, listerCanevas, renommerCanevas, supprimerCanevas } from '../services/canevas';

export async function canevasRoutes(app: FastifyInstance) {
  app.get('/api/canevas', async () => listerCanevas());

  // Enregistre une messe comme canevas (remplacer: true pour écraser un canevas du même nom)
  app.post('/api/canevas', async (req, reply) => {
    const r = await creerCanevasDepuisMesse(CanevasCreation.parse(req.body));
    return reply.code(r.remplace ? 200 : 201).send(r);
  });

  app.patch('/api/canevas/:id', async (req) => {
    const { id } = IdParam.parse(req.params);
    return renommerCanevas(id, CanevasRenommage.parse(req.body).nom);
  });

  app.delete('/api/canevas/:id', async (req, reply) => {
    const { id } = IdParam.parse(req.params);
    await supprimerCanevas(id);
    return reply.code(204).send();
  });
}

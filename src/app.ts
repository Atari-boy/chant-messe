import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import { config } from './config';
import { HttpError } from './errors';
import { chantsRoutes } from './routes/chants';
import { messesRoutes } from './routes/messes';
import { feuilleRoutes } from './routes/feuille';
import { diaposRoutes } from './routes/diapos';
import { canevasRoutes } from './routes/canevas';
import { tableauxRoutes } from './routes/tableaux';

export async function buildApp() {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });
  await app.register(cors, {
    origin: config.corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // Protection minimale par jeton, utile dès que l'API est publique
  app.addHook('onRequest', async (req, reply) => {
    // Seule l'API est protégée : les pages de l'interface doivent se charger pour pouvoir demander le jeton
    if (!config.apiToken || req.method === 'OPTIONS' || !req.url.startsWith('/api/') || req.url === '/api/sante') return;
    const fourni = Buffer.from(req.headers.authorization ?? '');
    const attendu = Buffer.from(`Bearer ${config.apiToken}`);
    if (fourni.length !== attendu.length || !timingSafeEqual(fourni, attendu)) {
      return reply.code(401).send({ erreur: 'Non autorisé' });
    }
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ erreur: err.message, details: err.details });
    if (err instanceof ZodError) return reply.code(400).send({ erreur: 'Données invalides', details: err.issues });
    const e = err as { code?: string; statusCode?: number; message?: string };
    if (e.code === '23503') return reply.code(400).send({ erreur: 'Référence invalide (chant ou section inexistant)' });
    if (e.code === '23505') return reply.code(409).send({ erreur: 'Conflit : valeur déjà utilisée' });
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ erreur: e.message });
    app.log.error(err);
    return reply.code(500).send({ erreur: 'Erreur interne' });
  });

  app.get('/api/sante', async () => ({ ok: true }));
  await app.register(chantsRoutes);
  await app.register(messesRoutes);
  await app.register(feuilleRoutes);
  await app.register(diaposRoutes);
  await app.register(canevasRoutes);
  await app.register(tableauxRoutes);

  // Interface Angular compilée (si présente) + repli sur index.html pour les routes de l'interface
  if (existsSync(config.frontendDist)) {
    await app.register(fastifyStatic, { root: config.frontendDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ erreur: 'Introuvable' });
    });
  }
  return app;
}

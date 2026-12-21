export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://localhost:5432/chants',
  port: Number(process.env.PORT ?? 3000),
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:4200').split(',').map((s) => s.trim()),
  apiToken: process.env.API_TOKEN ?? '',
  // Dossier de l'interface Angular compilée : s'il existe, l'API le sert (un seul déploiement)
  frontendDist: process.env.FRONTEND_DIST ?? new URL('../frontend/dist/frontend/browser', import.meta.url).pathname,
};

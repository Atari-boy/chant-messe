// Le jeton protège l'API, mais pas les pages de l'interface (sinon elle ne pourrait pas demander le jeton).
import test from 'node:test';
import assert from 'node:assert/strict';

test('API_TOKEN : /api protégée, /api/sante et les pages libres', async () => {
  process.env.API_TOKEN = 'secret123';
  process.env.DATABASE_URL ??= 'postgres://localhost:1/inutile';
  const { buildApp } = await import('../src/app');
  const app = await buildApp();
  const get = (url: string, authorization?: string) =>
    app.inject({ method: 'GET', url, headers: authorization ? { authorization } : {} });

  assert.equal((await get('/api/chants')).statusCode, 401);
  assert.equal((await get('/api/chants', 'Bearer faux')).statusCode, 401);
  assert.equal((await get('/api/sante')).statusCode, 200);
  assert.notEqual((await get('/messes')).statusCode, 401); // page de l'interface
  await app.close();
});

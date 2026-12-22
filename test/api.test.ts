// Test d'intégration : nécessite une base PostgreSQL vide ou jetable.
//   TEST_DATABASE_URL=postgres://... npm test
// (les tables sont recréées à chaque exécution)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const url = process.env.TEST_DATABASE_URL;
const options = { skip: url ? false : 'TEST_DATABASE_URL non défini' };

type App = Awaited<ReturnType<typeof import('../src/app').buildApp>>;
let app: App;
let pool: typeof import('../src/db').pool;

before(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  process.env.NODE_ENV = 'test';
  ({ pool } = await import('../src/db'));
  await pool.query(
    'DROP TABLE IF EXISTS messe_diapo, messe_feuille_bloc, messe_section, messe, chant_section_habituelle, chant_sequence, chant_partie, chant, section_modele CASCADE',
  );
  await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  app = await (await import('../src/app')).buildApp();
});
after(async () => {
  if (!url) return;
  await app.close();
  await pool.end();
});

const chantExemple = {
  titre: 'Chant de test',
  auteur: 'Anonyme',
  parties: [
    { cle: 'c1', type: 'couplet', numero: 1, texte: 'Premier couplet\nsur deux lignes' },
    { cle: 'r', type: 'refrain', texte: 'Le refrain' },
    { cle: 'c2', type: 'couplet', numero: 2, texte: 'Second couplet' },
  ],
  sequence: ['c1', 'r', 'c2', 'r'],
  sections_habituelles: [1, 14],
};

test('chants : création, lecture, modification, validation, suppression', options, async () => {
  const bad = await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, sequence: ['zzz'] } });
  assert.equal(bad.statusCode, 400);

  const created = await app.inject({ method: 'POST', url: '/api/chants', payload: chantExemple });
  assert.equal(created.statusCode, 201);
  const chant = created.json();
  assert.deepEqual(chant.sequence, ['c1', 'refrain', 'c2', 'refrain']);

  const search = await app.inject({ method: 'GET', url: '/api/chants?q=test&section=14' });
  assert.equal(search.json().length, 1);

  const upd = await app.inject({
    method: 'PUT',
    url: `/api/chants/${chant.id}`,
    payload: { ...chantExemple, titre: 'Renommé', sequence: ['c1', 'r'] },
  });
  assert.equal(upd.json().titre, 'Renommé');
  assert.equal(upd.json().sequence.length, 2);

  const del = await app.inject({ method: 'DELETE', url: `/api/chants/${chant.id}` });
  assert.equal(del.statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: `/api/chants/${chant.id}` })).statusCode, 404);
});

test('messe : sections, brouillon, retouche, PDF, suppression d\'un chant utilisé', options, async () => {
  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: chantExemple })).json();
  const messe = (
    await app.inject({
      method: 'POST',
      url: '/api/messes',
      payload: { titre: 'Messe de test', date_messe: '2026-12-25', preambule: 'Préambule de test' },
    })
  ).json();
  assert.equal(messe.sections.length, 14);

  const ouverture = messe.sections[0];
  const r1 = await app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${ouverture.id}`, payload: { chant_id: chant.id } });
  assert.equal(r1.json().chant_titre, 'Chant de test');
  const psaume = messe.sections.find((s: { nom: string }) => s.nom === 'Psaume');
  await app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${psaume.id}`, payload: { texte_libre: 'Texte du psaume' } });
  // Même chant dans une autre section (Envoi)
  const envoi = messe.sections.at(-1);
  await app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${envoi.id}`, payload: { chant_id: chant.id } });

  // Messe spéciale : retirer le Credo, ajouter une section libre en 2e position
  const credo = messe.sections.find((s: { nom: string }) => s.nom === 'Credo');
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/messes/${messe.id}/sections/${credo.id}` })).statusCode, 204);
  const ajout = await app.inject({
    method: 'POST',
    url: `/api/messes/${messe.id}/sections`,
    payload: { nom: 'Procession', texte_libre: 'Texte de procession', position: 2 },
  });
  assert.equal(ajout.statusCode, 201);
  const apres = (await app.inject({ method: 'GET', url: `/api/messes/${messe.id}` })).json();
  assert.equal(apres.sections.length, 14);
  assert.equal(apres.sections[1].nom, 'Procession');
  assert.deepEqual(apres.sections.map((s: { position: number }) => s.position), Array.from({ length: 14 }, (_, i) => i + 1));

  // PDF refusé tant qu'il n'y a pas de brouillon
  assert.equal((await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/feuille.pdf` })).statusCode, 409);

  const gen = await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/feuille/brouillon` });
  assert.equal(gen.statusCode, 200);
  const apresGen = (await app.inject({ method: 'GET', url: `/api/messes/${messe.id}` })).json();
  assert.equal(apresGen.a_brouillon_feuille, true);
  assert.equal(apresGen.a_brouillon_diapos, false);
  const { blocs, avertissements } = gen.json();
  assert.equal(blocs[0].texte, 'Messe de test 25/12/2026');
  assert.ok(avertissements.length > 0); // sections encore vides
  assert.ok(blocs.some((b: { etiquette: string }) => b.etiquette === 'Procession :'));

  // Régénérer sans force est refusé (protège les retouches)
  assert.equal((await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/feuille/brouillon` })).statusCode, 409);

  // Retouche manuelle
  blocs[1].texte = 'Préambule retouché à la main';
  const put = await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/feuille/brouillon`, payload: { blocs } });
  assert.equal(put.json().blocs[1].texte, 'Préambule retouché à la main');

  const pdf = await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/feuille.pdf` });
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');

  // Chant utilisé : suppression refusée, puis forcée ; le brouillon reste intact
  const refus = await app.inject({ method: 'DELETE', url: `/api/chants/${chant.id}` });
  assert.equal(refus.statusCode, 409);
  assert.equal(refus.json().details.utilisations.length, 2);
  const forcee = await app.inject({ method: 'DELETE', url: `/api/chants/${chant.id}?force=true` });
  assert.equal(forcee.json().sections_videes, 2);
  const brouillon = (await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/feuille/brouillon` })).json();
  assert.equal(brouillon.blocs[1].texte, 'Préambule retouché à la main');
  assert.ok(brouillon.blocs.some((b: { texte: string }) => b.texte === 'Le refrain'));
});

test('diaporama : image, texte pour les diapos, brouillon, retouche, PDF', options, async () => {
  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: chantExemple })).json();
  const messe = (
    await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Messe diapos', date_messe: '2026-04-05', preambule: 'Préambule' } })
  ).json();
  const section = (nom: string) => messe.sections.find((s: { nom: string }) => s.nom === nom);
  const patch = (id: number, payload: object) =>
    app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${id}`, payload });

  await patch(section('Ouverture').id, { chant_id: chant.id });
  await patch(section('Credo').id, { texte_libre: 'Credo abrégé', texte_diapos: 'Un\n\nDeux\n\nTrois' });
  await patch(section('Alléluia').id, { afficher_diapos: false });

  // Image : refus d'un fichier qui n'en est pas un, puis envoi d'un vrai PNG
  const faux = await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/image`, headers: { 'content-type': 'image/png' }, payload: Buffer.from('pas une image') });
  assert.equal(faux.statusCode, 400);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const ok = await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/image`, headers: { 'content-type': 'image/png' }, payload: png });
  assert.equal(ok.statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/image` })).headers['content-type'], 'image/png');

  const gen = await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/diapos/brouillon` });
  assert.equal(gen.statusCode, 200);
  const { diapos } = gen.json();
  // image + (vide + 4 parties) + (vide + 3 paragraphes de Credo) + vide final
  assert.deepEqual(
    diapos.map((d: { type: string }) => d.type),
    ['image', 'vide', 'texte', 'texte', 'texte', 'texte', 'vide', 'texte', 'texte', 'texte', 'vide'],
  );
  assert.equal(diapos[0].texte, 'Préambule');

  assert.equal((await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/diapos/brouillon` })).statusCode, 409);

  diapos[2].texte = 'Retouché à la main';
  const put = await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/diapos/brouillon`, payload: { diapos } });
  assert.equal(put.json().diapos[2].texte, 'Retouché à la main');

  const pdf = await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/diapos.pdf` });
  assert.equal(pdf.statusCode, 200);
  assert.equal(pdf.rawPayload.subarray(0, 5).toString(), '%PDF-');
  assert.equal((pdf.rawPayload.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, diapos.length);
});

test('diaporama : image sans préambule', options, async () => {
  const messe = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Sans préambule', date_messe: '2026-05-01' } })).json();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/image`, headers: { 'content-type': 'image/png' }, payload: png });
  const psaume = messe.sections.find((s: { nom: string }) => s.nom === 'Psaume');
  await app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${psaume.id}`, payload: { texte_libre: 'Texte' } });
  const gen = await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/diapos/brouillon` });
  assert.equal(gen.statusCode, 200);
  assert.deepEqual(gen.json().diapos[0], { type: 'image', texte: null });
  const pdf = await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/diapos.pdf` });
  assert.equal(pdf.statusCode, 200);
});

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
    'DROP TABLE IF EXISTS canevas_section, canevas, messe_diapo, messe_pdf, messe_feuille_bloc, messe_section, messe, chant_section_habituelle, chant_sequence, chant_partie, chant, section_modele CASCADE',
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

test('changements du 22/12 : liens, chant du diaporama, Alléluia, nom du PDF, migration', options, async () => {
  const partie = (texte: string) => ({ parties: [{ cle: 'refrain', type: 'refrain', texte }], sequence: ['refrain'] });
  const court = (await app.inject({ method: 'POST', url: '/api/chants', payload: { titre: 'Credo court', ...partie('Je crois (court)'), url_ecoute: ' https://youtu.be/abc ', url_partition: '' } })).json();
  assert.equal(court.url_ecoute, 'https://youtu.be/abc');
  assert.equal(court.url_partition, null);
  const long = (await app.inject({ method: 'POST', url: '/api/chants', payload: { titre: 'Credo long', ...partie('Je crois (long)'), url_partition: 'https://exemple.org/p.pdf' } })).json();
  const mauvais = await app.inject({ method: 'POST', url: '/api/chants', payload: { titre: 'X', ...partie('x'), url_ecoute: 'javascript:alert(1)' } });
  assert.equal(mauvais.statusCode, 400);

  const messe = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Sainte Famille', date_messe: '2027-03-01' } })).json();
  const sec = (nom: string) => messe.sections.find((s: { nom: string }) => s.nom === nom);
  assert.equal(sec('Alléluia').afficher_diapos, false);
  assert.equal(sec('Credo').afficher_diapos, true);
  const ajout = (await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/sections`, payload: { nom: 'Alléluia', section_modele_id: 5 } })).json();
  assert.equal(ajout.afficher_diapos, false);

  // chant du diaporama impossible sans chant de feuille, puis possible
  const credo = sec('Credo');
  const sans = await app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${credo.id}`, payload: { chant_diapos_id: long.id } });
  assert.equal(sans.statusCode, 400);
  const ok = await app.inject({ method: 'PATCH', url: `/api/messes/${messe.id}/sections/${credo.id}`, payload: { chant_id: court.id, chant_diapos_id: long.id } });
  assert.equal(ok.json().chant_diapos_titre, 'Credo long');
  assert.equal(ok.json().chant_url_ecoute, 'https://youtu.be/abc');

  const f = (await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/feuille/brouillon` })).json();
  assert.ok(f.avertissements);
  const blocs = (await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/feuille/brouillon` })).json().blocs;
  assert.deepEqual(blocs.find((b: { etiquette: string }) => b.etiquette === 'Credo :'), { style: 'bloc', etiquette: 'Credo :', texte: 'Je crois (court)', separateur: 'double' });
  await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/diapos/brouillon` });
  const diapos = (await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/diapos/brouillon` })).json().diapos;
  assert.ok(diapos.some((d: { texte: string }) => d.texte === 'Je crois (long)'));
  assert.ok(!diapos.some((d: { texte: string }) => d.texte === 'Je crois (court)'));

  // nom du PDF de la feuille
  const pdf = await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/feuille.pdf` });
  assert.match(String(pdf.headers['content-disposition']), /filename="Sainte Famille 2027-03-01\.pdf"/);

  // utilisation d'un chant « diaporama » signalée à la suppression
  const util = await app.inject({ method: 'DELETE', url: `/api/chants/${long.id}` });
  assert.equal(util.statusCode, 409);
  assert.match(JSON.stringify(util.json().details), /Credo \(diaporama\)/);

  // migration idempotente sur une base « ancienne »
  await pool.query('ALTER TABLE section_modele DROP COLUMN etiquette_simple, DROP COLUMN afficher_diapos_defaut');
  await pool.query('ALTER TABLE messe_section DROP COLUMN chant_diapos_id');
  await pool.query('ALTER TABLE chant DROP COLUMN url_ecoute, DROP COLUMN url_partition');
  // anciens brouillons de feuille (sans colonne « separateur »)
  await pool.query('ALTER TABLE messe_feuille_bloc DROP COLUMN separateur');
  const anc = (await pool.query("INSERT INTO messe (titre, date_messe) VALUES ('Ancienne', '2026-01-01') RETURNING id")).rows[0].id;
  for (const [i, e] of [null, 'Kyrie : couplet 1 :', 'Kyrie : couplet 2 :', 'Kyrie : refrain :', 'Psaume :', 'Gloria : refrain :'].entries()) {
    await pool.query("INSERT INTO messe_feuille_bloc (messe_id, position, style, etiquette, texte) VALUES ($1,$2,$3,$4,'x')", [anc, i + 1, e ? 'bloc' : 'titre', e]);
  }
  await pool.query('DROP TABLE canevas_section, canevas');
  // anciens diaporamas (sans PDF insérables)
  await pool.query('ALTER TABLE messe_diapo DROP COLUMN pdf_id');
  await pool.query('DROP TABLE messe_pdf');
  await pool.query('ALTER TABLE messe_diapo DROP CONSTRAINT messe_diapo_type_ck, DROP CONSTRAINT messe_diapo_texte_ck');
  await pool.query("ALTER TABLE messe_diapo ADD CHECK (type IN ('image','vide','texte')), ADD CHECK (type IN ('vide','image') OR texte IS NOT NULL)");
  const migration = readFileSync(new URL('../db/migrations.sql', import.meta.url), 'utf8');
  await pool.query(migration);
  await pool.query(migration); // rejouable
  const seps = await pool.query('SELECT separateur FROM messe_feuille_bloc WHERE messe_id = $1 ORDER BY position', [anc]);
  assert.deepEqual(seps.rows.map((x) => x.separateur), ['double', 'simple', 'simple', 'double', 'double', 'double']);
  const pdfOk = (await pool.query("INSERT INTO messe_pdf (messe_id, nom, nb_pages, data) VALUES ($1,'a.pdf',1,'\\x00') RETURNING id", [anc])).rows[0].id;
  await pool.query("INSERT INTO messe_diapo (messe_id, position, type, pdf_id) VALUES ($1, 1, 'pdf', $2)", [anc, pdfOk]);
  const cv = await pool.query('SELECT c.nom, count(s.id)::int AS n FROM canevas c JOIN canevas_section s ON s.canevas_id = c.id WHERE c.par_defaut GROUP BY c.nom');
  assert.deepEqual(cv.rows, [{ nom: 'Messe ordinaire', n: 14 }]);
  const r = await pool.query("SELECT nom FROM section_modele WHERE etiquette_simple ORDER BY ordre");
  assert.deepEqual(r.rows.map((x) => x.nom), ['Psaume', 'Alléluia', 'Credo', 'Prières universelles', 'Anamnèse', 'Notre Père']);
  const a = await pool.query("SELECT afficher_diapos_defaut FROM section_modele WHERE nom = 'Alléluia'");
  assert.equal(a.rows[0].afficher_diapos_defaut, false);
});

test('canevas : enregistrer une messe, créer depuis un canevas, renommer, supprimer', options, async () => {
  const defaut = (await app.inject({ method: 'GET', url: '/api/canevas' })).json();
  assert.equal(defaut[0].nom, 'Messe ordinaire');
  assert.equal(defaut[0].nb_sections, 14);
  assert.equal(defaut[0].par_defaut, true);

  // messe de Noël : on retire le Gloria du canevas ordinaire, on ajoute une section libre
  const noel = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Noël', date_messe: '2026-12-25' } })).json();
  const gloria = noel.sections.find((s: { nom: string }) => s.nom === 'Gloria');
  await app.inject({ method: 'DELETE', url: `/api/messes/${noel.id}/sections/${gloria.id}` });
  await app.inject({ method: 'POST', url: `/api/messes/${noel.id}/sections`, payload: { nom: 'Veillée', position: 1 } });
  const pas1 = noel.sections.find((s: { nom: string }) => s.nom === 'Alléluia');
  await app.inject({ method: 'PATCH', url: `/api/messes/${noel.id}/sections/${pas1.id}`, payload: { afficher_diapos: true } });

  const c = await app.inject({ method: 'POST', url: '/api/canevas', payload: { nom: 'Noël', messe_id: noel.id } });
  assert.equal(c.statusCode, 201);
  assert.equal(c.json().nb_sections, 14);
  const doublon = await app.inject({ method: 'POST', url: '/api/canevas', payload: { nom: 'noël', messe_id: noel.id } });
  assert.equal(doublon.statusCode, 409);
  const remplace = await app.inject({ method: 'POST', url: '/api/canevas', payload: { nom: 'Noël', messe_id: noel.id, remplacer: true } });
  assert.equal(remplace.statusCode, 200);

  const m = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Messe de minuit', date_messe: '2026-12-24', canevas_id: c.json().id } })).json();
  assert.equal(m.sections.length, 14);
  assert.equal(m.sections[0].nom, 'Veillée');
  assert.equal(m.sections[0].section_modele_id, null);
  assert.ok(!m.sections.some((s: { nom: string }) => s.nom === 'Gloria'));
  assert.equal(m.sections.find((s: { nom: string }) => s.nom === 'Alléluia').afficher_diapos, true); // état copié du canevas
  assert.ok(m.sections.every((s: { chant_id: number | null }) => s.chant_id === null)); // jamais les chants
  const defautMesse = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Ordinaire', date_messe: '2027-01-03' } })).json();
  assert.equal(defautMesse.sections.length, 14);
  assert.equal(defautMesse.sections[0].nom, 'Ouverture');

  assert.equal((await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'X', date_messe: '2027-01-03', canevas_id: 99999 } })).statusCode, 404);
  const ren = await app.inject({ method: 'PATCH', url: `/api/canevas/${c.json().id}`, payload: { nom: 'Noël complet' } });
  assert.equal(ren.json().nom, 'Noël complet');
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/canevas/${c.json().id}`, payload: { nom: 'Messe ordinaire' } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/canevas/${defaut[0].id}` })).statusCode, 409); // défaut protégé
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/canevas/${c.json().id}` })).statusCode, 204);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/canevas/${c.json().id}` })).statusCode, 404);
});

test('diaporama : insertion de PDF, fusion, nettoyage, nom du fichier', options, async () => {
  const { genererDiaposPdf } = await import('../src/pdf/diapos');
  const { PDFDocument } = await import('pdf-lib');
  const pages = async (b: Buffer) => (await PDFDocument.load(b)).getPageCount();
  const modele = await genererDiaposPdf('x', [{ type: 'texte', texte: 'a' }, { type: 'texte', texte: 'b' }, { type: 'texte', texte: 'c' }], null);
  const messe = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Épiphanie', date_messe: '2027-01-03', preambule: 'Bienvenue à tous' } })).json();
  await app.inject({ method: 'POST', url: `/api/messes/${messe.id}/diapos/brouillon` });
  const base = (await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/diapos/brouillon` })).json().diapos;

  const envoyer = (id: number, corps: Buffer | string, nom = 'Affiche.pdf') =>
    app.inject({ method: 'POST', url: `/api/messes/${id}/pdfs?nom=${encodeURIComponent(nom)}`, headers: { 'content-type': 'application/pdf' }, payload: corps });
  assert.equal((await envoyer(messe.id, 'ceci n\'est pas un pdf')).statusCode, 400);
  const ok = await envoyer(messe.id, modele);
  assert.equal(ok.statusCode, 201);
  assert.deepEqual([ok.json().nom, ok.json().nb_pages], ['Affiche.pdf', 3]);
  const pdfId = ok.json().id;
  assert.equal((await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/pdfs/${pdfId}` })).rawPayload.subarray(0, 5).toString(), '%PDF-');

  // le PDF d'une autre messe ne peut pas être utilisé
  const autre = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Autre', date_messe: '2027-01-10' } })).json();
  const etranger = (await envoyer(autre.id, modele)).json().id;
  const mauvais = await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/diapos/brouillon`, payload: { diapos: [...base, { type: 'pdf', pdf_id: etranger }] } });
  assert.equal(mauvais.statusCode, 400);
  assert.equal((await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/diapos/brouillon`, payload: { diapos: [...base, { type: 'pdf' }] } })).statusCode, 400);

  // insertion après la 1re diapositive
  const avec = [base[0], { type: 'pdf', pdf_id: pdfId }, ...base.slice(1)];
  const put = await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/diapos/brouillon`, payload: { diapos: avec } });
  assert.equal(put.statusCode, 200);
  const lu = put.json().diapos;
  assert.deepEqual([lu[1].type, lu[1].pdf_nom, lu[1].pdf_nb_pages], ['pdf', 'Affiche.pdf', 3]);
  const pdf = await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/diapos.pdf` });
  assert.equal(await pages(pdf.rawPayload), base.length + 3);
  assert.match(String(pdf.headers['content-disposition']), /filename="Epiphanie 2027-01-03\.pdf"; filename\*=UTF-8''%C3%89piphanie%202027-01-03\.pdf/);

  // retiré du brouillon puis enregistré : le PDF est supprimé
  await app.inject({ method: 'PUT', url: `/api/messes/${messe.id}/diapos/brouillon`, payload: { diapos: base } });
  assert.equal((await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/pdfs/${pdfId}` })).statusCode, 404);
  assert.equal(await pages((await app.inject({ method: 'GET', url: `/api/messes/${messe.id}/diapos.pdf` })).rawPayload), base.length);
});

test('messe : duplication (sections et chants copiés, ni image ni préambule ni brouillons)', options, async () => {
  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: chantExemple })).json();
  const src = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Source', date_messe: '2027-01-03', preambule: 'Préambule source' } })).json();
  const s0 = src.sections[0];
  await app.inject({ method: 'PATCH', url: `/api/messes/${src.id}/sections/${s0.id}`, payload: { chant_id: chant.id } });
  const sGloria = src.sections.find((s: { nom: string }) => s.nom === 'Gloria');
  await app.inject({ method: 'DELETE', url: `/api/messes/${src.id}/sections/${sGloria.id}` });
  await app.inject({ method: 'POST', url: `/api/messes/${src.id}/feuille/brouillon` });

  const r = await app.inject({ method: 'POST', url: `/api/messes/${src.id}/dupliquer`, payload: { titre: 'Copie', date_messe: '2027-01-10' } });
  assert.equal(r.statusCode, 201);
  const copie = r.json();
  assert.notEqual(copie.id, src.id);
  assert.equal(copie.titre, 'Copie');
  assert.equal(copie.date_messe, '2027-01-10');
  assert.equal(copie.preambule, null);
  assert.equal(copie.sections.length, 13);
  assert.equal(copie.sections[0].chant_id, chant.id);
  assert.ok(!copie.sections.some((s: { nom: string }) => s.nom === 'Gloria'));
  assert.equal((await app.inject({ method: 'GET', url: `/api/messes/${copie.id}/feuille/brouillon` })).statusCode, 404);
  // la source est intacte
  const apres = (await app.inject({ method: 'GET', url: `/api/messes/${src.id}` })).json();
  assert.equal(apres.preambule, 'Préambule source');
  assert.equal(apres.sections.length, 13);

  assert.equal((await app.inject({ method: 'POST', url: '/api/messes/999999/dupliquer', payload: { titre: 'X', date_messe: '2027-01-10' } })).statusCode, 404);
  assert.equal((await app.inject({ method: 'POST', url: `/api/messes/${src.id}/dupliquer`, payload: { titre: '', date_messe: '2027-01-10' } })).statusCode, 400);
});

test('couplets à chanter : filtrent la feuille et le diaporama', options, async () => {
  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: {
    titre: 'Chant à couplets',
    parties: [{ cle: 'r', type: 'refrain', texte: 'REFRAINTEXTE' }, { cle: 'c1', type: 'couplet', numero: 1, texte: 'PREMIERCOUPLET' }, { cle: 'c2', type: 'couplet', numero: 2, texte: 'DEUXIEMECOUPLET' }, { cle: 'c3', type: 'couplet', numero: 3, texte: 'TROISIEMECOUPLET' }],
    sequence: ['c1', 'r', 'c2', 'r', 'c3', 'r'],
  } })).json();
  const m = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Couplets', date_messe: '2027-02-07' } })).json();
  const ouv = m.sections[0];
  const mauvais = await app.inject({ method: 'PATCH', url: `/api/messes/${m.id}/sections/${ouv.id}`, payload: { chant_id: chant.id, couplets: 'abc' } });
  assert.equal(mauvais.statusCode, 400);
  const ok = await app.inject({ method: 'PATCH', url: `/api/messes/${m.id}/sections/${ouv.id}`, payload: { chant_id: chant.id, couplets: '1-2' } });
  assert.equal(ok.json().couplets, '1-2');
  const f = (await app.inject({ method: 'POST', url: `/api/messes/${m.id}/feuille/brouillon` })).json();
  const texte = JSON.stringify(f);
  assert.ok(texte.includes('PREMIERCOUPLET') && texte.includes('DEUXIEMECOUPLET'));
  assert.ok(!texte.includes('TROISIEMECOUPLET'));
  const d = (await app.inject({ method: 'POST', url: `/api/messes/${m.id}/diapos/brouillon` })).json();
  assert.ok(!JSON.stringify(d).includes('TROISIEMECOUPLET'));
  // la duplication reprend les couplets
  const copie = (await app.inject({ method: 'POST', url: `/api/messes/${m.id}/dupliquer`, payload: { titre: 'Copie couplets', date_messe: '2027-02-14' } })).json();
  assert.equal(copie.sections[0].couplets, '1-2');
  // effacer le filtre
  const tous = await app.inject({ method: 'PATCH', url: `/api/messes/${m.id}/sections/${ouv.id}`, payload: { couplets: '' } });
  assert.equal(tous.json().couplets, null);
});

test('tableau mensuel : analyse du PDF et création des messes en lot', options, async () => {
  const pdf = readFileSync(new URL('./fixtures/janvier-2027.pdf.fixture', import.meta.url));
  const r = await app.inject({ method: 'POST', url: '/api/tableaux/analyser', headers: { 'content-type': 'application/pdf' }, payload: pdf });
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().messes.length, 5);
  const mauvais = await app.inject({ method: 'POST', url: '/api/tableaux/analyser', headers: { 'content-type': 'application/pdf' }, payload: Buffer.from('pas un pdf') });
  assert.equal(mauvais.statusCode, 400);
  const vide = await app.inject({ method: 'POST', url: '/api/tableaux/analyser', headers: { 'content-type': 'application/pdf' }, payload: Buffer.from('%PDF-1.4\n%%EOF') });
  assert.equal(vide.statusCode, 422);

  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: chantExemple })).json();
  const lot = await app.inject({
    method: 'POST',
    url: '/api/messes/lot',
    payload: {
      messes: [
        { titre: 'Epiphanie', date_messe: '2027-01-03', sections: [
          { nom: 'ouverture', chant_id: chant.id, couplets: '1-2' },
          { nom: 'Psaume', texte_libre: 'Toutes les nations, Seigneur' },
          { nom: 'Section inconnue', texte_libre: 'x' },
        ] },
        { titre: 'Baptême du Seigneur', date_messe: '2027-01-10', sections: [{ nom: 'Communion', chant_id: chant.id, afficher_diapos: false }] },
      ],
    },
  });
  assert.equal(lot.statusCode, 201);
  const crees = lot.json();
  assert.equal(crees.length, 2);
  assert.deepEqual(crees[0].non_placees, ['Section inconnue']);
  const m = (await app.inject({ method: 'GET', url: `/api/messes/${crees[0].id}` })).json();
  assert.equal(m.sections.length, 14);
  assert.equal(m.sections.find((s: { nom: string }) => s.nom === 'Ouverture').chant_id, chant.id);
  assert.equal(m.sections.find((s: { nom: string }) => s.nom === 'Ouverture').couplets, '1-2');
  assert.equal(m.sections.find((s: { nom: string }) => s.nom === 'Psaume').texte_libre, 'Toutes les nations, Seigneur');
  const m2 = (await app.inject({ method: 'GET', url: `/api/messes/${crees[1].id}` })).json();
  assert.equal(m2.sections.find((s: { nom: string }) => s.nom === 'Communion').afficher_diapos, false);
  assert.equal(m2.sections.find((s: { nom: string }) => s.nom === 'Envoi').afficher_diapos, true);

  // tout ou rien : une erreur dans la 2e messe n'en laisse aucune
  const avant = (await app.inject({ method: 'GET', url: '/api/messes' })).json().length;
  const ko = await app.inject({
    method: 'POST',
    url: '/api/messes/lot',
    payload: { messes: [
      { titre: 'A', date_messe: '2027-02-07', sections: [] },
      { titre: 'B', date_messe: '2027-02-14', sections: [{ nom: 'Envoi', chant_id: chant.id, texte_libre: 'les deux' }] },
    ] },
  });
  assert.equal(ko.statusCode, 400);
  assert.equal((await app.inject({ method: 'GET', url: '/api/messes' })).json().length, avant);
});

test('Notre Père et Credo : versions imposées à la création d\'une messe', options, async () => {
  const mk = async (titre: string) =>
    (await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, titre, sections_habituelles: [] } })).json();
  const npFeuille = await mk('Notre Père (feuille de chant)');
  const np = await mk('Notre Père');
  const credoFeuille = await mk('Credo (feuille de chant)');
  const credo = await mk('Credo');
  const m = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Fixes', date_messe: '2027-04-04' } })).json();
  const sec = (nom: string) => m.sections.find((s: { nom: string }) => s.nom === nom);
  assert.equal(sec('Notre Père').chant_id, npFeuille.id);
  assert.equal(sec('Notre Père').chant_diapos_id, np.id);
  assert.equal(sec('Credo').chant_id, credoFeuille.id);
  assert.equal(sec('Credo').chant_diapos_id, credo.id);
  assert.equal(sec('Gloria').chant_id, null);
  // via le tableau mensuel aussi
  const lot = (await app.inject({ method: 'POST', url: '/api/messes/lot', payload: { messes: [{ titre: 'Lot', date_messe: '2027-04-11', sections: [] }] } })).json();
  const m2 = (await app.inject({ method: 'GET', url: `/api/messes/${lot[0].id}` })).json();
  assert.equal(m2.sections.find((s: { nom: string }) => s.nom === 'Credo').chant_diapos_id, credo.id);
});

test('Alléluia (feuille de chant) par défaut à la création d\'une messe', options, async () => {
  const a = (await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, titre: 'Alléluia (feuille de chant)' } })).json();
  const m = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Alléluia', date_messe: '2027-05-02' } })).json();
  const s = m.sections.find((x: { nom: string }) => x.nom === 'Alléluia');
  assert.equal(s.chant_id, a.id);
  assert.equal(s.chant_diapos_id, null);
});

test('chants importés : marqueurs importé / à vérifier', options, async () => {
  const c = (await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, titre: 'Importé douteux', importe: true, a_verifier: true } })).json();
  assert.equal(c.importe, true);
  assert.equal(c.a_verifier, true);
  const manuel = (await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, titre: 'Fait main', a_verifier: true } })).json();
  assert.equal(manuel.importe, false);
  assert.equal(manuel.a_verifier, false); // sans import, pas de marqueur
  const liste = (await app.inject({ method: 'GET', url: '/api/chants?statut=a_verifier' })).json();
  assert.ok(liste.some((x: { id: number }) => x.id === c.id));
  assert.ok(!liste.some((x: { id: number }) => x.id === manuel.id));
  const ok = await app.inject({ method: 'PATCH', url: `/api/chants/${c.id}/verification`, payload: { a_verifier: false } });
  assert.equal(ok.json().a_verifier, false);
  assert.equal(ok.json().importe, true);
  // une modification ordinaire (éditeur) ne perd pas le marqueur « importé »
  const maj = await app.inject({ method: 'PUT', url: `/api/chants/${c.id}`, payload: { ...chantExemple, titre: 'Importé corrigé' } });
  assert.equal(maj.json().importe, true);
  assert.equal((await app.inject({ method: 'PATCH', url: '/api/chants/999999/verification', payload: { a_verifier: true } })).statusCode, 404);
});

test('suppression en lot de messes et de chants', options, async () => {
  const mk = async (t: string) => (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: t, date_messe: '2027-06-06' } })).json();
  const [a, b, c] = [await mk('A'), await mk('B'), await mk('C')];
  const r = await app.inject({ method: 'POST', url: '/api/messes/suppression', payload: { ids: [a.id, b.id] } });
  assert.equal(r.json().supprimees, 2);
  assert.equal((await app.inject({ method: 'GET', url: `/api/messes/${c.id}` })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/api/messes/suppression', payload: {} })).statusCode, 400);

  const ch = (await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, titre: 'Utilisé en lot' } })).json();
  const sec = c.sections[0];
  await app.inject({ method: 'PATCH', url: `/api/messes/${c.id}/sections/${sec.id}`, payload: { chant_id: ch.id } });
  const refus = await app.inject({ method: 'POST', url: '/api/chants/suppression', payload: { ids: [ch.id] } });
  assert.equal(refus.statusCode, 409);
  const force = await app.inject({ method: 'POST', url: '/api/chants/suppression', payload: { ids: [ch.id], force: true } });
  assert.equal(force.json().supprimes, 1);
  // tout supprimer
  const tout = await app.inject({ method: 'POST', url: '/api/messes/suppression', payload: { tous: true } });
  assert.ok(tout.json().supprimees >= 1);
  assert.equal((await app.inject({ method: 'GET', url: '/api/messes' })).json().length, 0);
  const touts = await app.inject({ method: 'POST', url: '/api/chants/suppression', payload: { tous: true, force: true } });
  assert.ok(touts.json().supprimes >= 1);
  assert.equal((await app.inject({ method: 'GET', url: '/api/chants' })).json().length, 0);
});

test('tableau mensuel PDF des messes choisies', options, async () => {
  const a = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Tab A', date_messe: '2027-06-06' } })).json();
  const b = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Tab B', date_messe: '2027-06-13' } })).json();
  const r = await app.inject({ method: 'POST', url: '/api/messes/tableau.pdf', payload: { ids: [b.id, a.id] } });
  assert.equal(r.statusCode, 200);
  assert.match(String(r.headers['content-type']), /application\/pdf/);
  assert.equal(r.rawPayload.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.match(String(r.headers['content-disposition']), /Grille%20juin%202027/);
  const vide = await app.inject({ method: 'POST', url: '/api/messes/tableau.pdf', payload: { ids: [] } });
  assert.equal(vide.statusCode, 400);
  const inconnu = await app.inject({ method: 'POST', url: '/api/messes/tableau.pdf', payload: { ids: [99999999] } });
  assert.equal(inconnu.statusCode, 404);
});

test('chant / texte libre : les deux sont conservés, seul le choix final est généré', options, async () => {
  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: { titre: 'Chant bascule', parties: [{ cle: 'r', type: 'refrain', texte: 'TEXTECHANT' }], sequence: ['r'] } })).json();
  const m = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Bascule', date_messe: '2027-07-04' } })).json();
  const url = `/api/messes/${m.id}/sections/${m.sections[0].id}`;
  const patch = async (payload: object) => (await app.inject({ method: 'PATCH', url, payload })).json();
  let s = await patch({ chant_id: chant.id, utiliser_texte: false });
  s = await patch({ texte_libre: 'MONTEXTELIBRE', utiliser_texte: true });
  assert.equal(s.chant_id, chant.id); // le chant est conservé
  assert.equal(s.texte_libre, 'MONTEXTELIBRE');
  const texte = (await app.inject({ method: 'POST', url: `/api/messes/${m.id}/feuille/brouillon?force=true`, payload: {} })).json();
  assert.ok(JSON.stringify(texte.blocs).includes('MONTEXTELIBRE'));
  assert.ok(!JSON.stringify(texte.blocs).includes('TEXTECHANT'));
  s = await patch({ utiliser_texte: false });
  assert.equal(s.texte_libre, 'MONTEXTELIBRE'); // le texte est conservé aussi
  const ch = (await app.inject({ method: 'POST', url: `/api/messes/${m.id}/feuille/brouillon?force=true`, payload: {} })).json();
  assert.ok(JSON.stringify(ch.blocs).includes('TEXTECHANT'));
  assert.ok(!JSON.stringify(ch.blocs).includes('MONTEXTELIBRE'));
});

test('sections retouchées : repérées par rapport à la génération, effacées à la régénération', options, async () => {
  const chant = (await app.inject({ method: 'POST', url: '/api/chants', payload: { titre: 'Chant retouche', parties: [{ cle: 'r', type: 'refrain', texte: 'ORIGINAL' }], sequence: ['r'] } })).json();
  const m = (await app.inject({ method: 'POST', url: '/api/messes', payload: { titre: 'Retouche', date_messe: '2027-07-11' } })).json();
  const ouv = m.sections[0];
  await app.inject({ method: 'PATCH', url: `/api/messes/${m.id}/sections/${ouv.id}`, payload: { chant_id: chant.id } });
  await app.inject({ method: 'POST', url: `/api/messes/${m.id}/feuille/brouillon?force=true`, payload: {} });
  await app.inject({ method: 'POST', url: `/api/messes/${m.id}/diapos/brouillon?force=true`, payload: {} });
  const lire = async () => (await app.inject({ method: 'GET', url: `/api/messes/${m.id}` })).json().sections;
  assert.ok((await lire()).every((s: { retouche_feuille: boolean; retouche_diapos: boolean }) => !s.retouche_feuille && !s.retouche_diapos));
  // changer le chant après génération n'est pas une « retouche »
  await app.inject({ method: 'PATCH', url: `/api/messes/${m.id}/sections/${ouv.id}`, payload: { couplets: null, texte_libre: 'x' } });
  assert.ok((await lire()).every((s: { retouche_feuille: boolean }) => !s.retouche_feuille));
  // retouche manuelle de la feuille
  const blocs = (await app.inject({ method: 'GET', url: `/api/messes/${m.id}/feuille/brouillon` })).json().blocs;
  blocs.forEach((b: { etiquette: string | null; texte: string }) => { if (b.etiquette?.startsWith('Ouverture')) b.texte = 'MODIFIE'; });
  assert.equal((await app.inject({ method: 'PUT', url: `/api/messes/${m.id}/feuille/brouillon`, payload: { blocs } })).statusCode, 200);
  let s = await lire();
  assert.equal(s.find((x: { nom: string }) => x.nom === 'Ouverture').retouche_feuille, true);
  assert.equal(s.filter((x: { retouche_feuille: boolean }) => x.retouche_feuille).length, 1);
  // retouche du diaporama
  const d = (await app.inject({ method: 'GET', url: `/api/messes/${m.id}/diapos/brouillon` })).json().diapos;
  const i = d.findIndex((x: { texte: string | null }) => x.texte === 'ORIGINAL');
  d[i].texte = 'DIAPO MODIFIEE';
  await app.inject({ method: 'PUT', url: `/api/messes/${m.id}/diapos/brouillon`, payload: { diapos: d } });
  s = await lire();
  assert.equal(s.find((x: { nom: string }) => x.nom === 'Ouverture').retouche_diapos, true);
  // changer ou retirer le chant remet le badge à zéro
  await app.inject({ method: 'PATCH', url: `/api/messes/${m.id}/sections/${ouv.id}`, payload: { chant_id: null } });
  assert.ok((await lire()).every((x: { retouche_feuille: boolean; retouche_diapos: boolean }) => !x.retouche_feuille && !x.retouche_diapos));
  // régénérer remet à zéro
  await app.inject({ method: 'POST', url: `/api/messes/${m.id}/feuille/brouillon?force=true`, payload: {} });
  await app.inject({ method: 'POST', url: `/api/messes/${m.id}/diapos/brouillon?force=true`, payload: {} });
  assert.ok((await lire()).every((x: { retouche_feuille: boolean; retouche_diapos: boolean }) => !x.retouche_feuille && !x.retouche_diapos));
});

test('chants : duplication, sauvegarde, restauration (fusion puis remplacement)', options, async () => {
  const c = (await app.inject({ method: 'POST', url: '/api/chants', payload: { ...chantExemple, titre: 'Chant a sauvegarder' } })).json();
  const copie = (await app.inject({ method: 'POST', url: `/api/chants/${c.id}/dupliquer` })).json();
  assert.equal(copie.titre, 'Chant a sauvegarder (copie)');
  assert.deepEqual(copie.sequence, c.sequence);
  assert.deepEqual(copie.sections_habituelles, c.sections_habituelles);
  const copie2 = (await app.inject({ method: 'POST', url: `/api/chants/${c.id}/dupliquer` })).json();
  assert.equal(copie2.titre, 'Chant a sauvegarder (copie 2)');

  const sauv = await app.inject({ method: 'POST', url: '/api/chants/sauvegarde', payload: { ids: [c.id, copie.id] } });
  assert.equal(sauv.statusCode, 200);
  assert.match(String(sauv.headers['content-disposition']), /attachment/);
  const fichier = sauv.json();
  assert.equal(fichier.nombre, 2);
  assert.equal(typeof fichier.chants[0].sections_habituelles[0], 'string'); // noms de sections, pas des numéros

  const mauvais = await app.inject({ method: 'POST', url: '/api/chants/restauration', payload: { mode: 'fusion', sauvegarde: { format: 'autre' } } });
  assert.equal(mauvais.statusCode, 400);

  // fusion : les chants déjà présents ne sont pas dupliqués
  const f1 = (await app.inject({ method: 'POST', url: '/api/chants/restauration', payload: { mode: 'fusion', sauvegarde: fichier } })).json();
  assert.equal(f1.ajoutes, 0);
  assert.equal(f1.ignores.length, 2);
  // le chant manquant est recréé
  await app.inject({ method: 'DELETE', url: `/api/chants/${copie.id}` });
  const f2 = (await app.inject({ method: 'POST', url: '/api/chants/restauration', payload: { mode: 'fusion', sauvegarde: fichier } })).json();
  assert.equal(f2.ajoutes, 1);
  // remplacement : la bibliothèque devient exactement la sauvegarde
  const r = (await app.inject({ method: 'POST', url: '/api/chants/restauration', payload: { mode: 'remplacement', sauvegarde: fichier } })).json();
  assert.equal(r.ajoutes, 2);
  const liste = (await app.inject({ method: 'GET', url: '/api/chants?limite=1000' })).json();
  assert.equal(liste.length, 2);
});

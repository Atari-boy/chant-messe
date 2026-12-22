import test from 'node:test';
import assert from 'node:assert/strict';
import { construireDiapos, type MesseDiaposSource, type SectionDiapoSource } from '../src/domain/diapos';
import { genererDiaposPdf } from '../src/pdf/diapos';

const chant = {
  titre: 'Chant A',
  parties: [
    { id: 1, type: 'couplet' as const, numero: 1, texte: 'Couplet un' },
    { id: 2, type: 'refrain' as const, numero: null, texte: 'Refrain' },
  ],
  sequence: [1, 2, 1, 2],
};
const sec = (nom: string, extra: Partial<SectionDiapoSource> = {}): SectionDiapoSource => ({
  nom,
  texteLibre: null,
  chant: null,
  afficherDiapos: true,
  texteDiapos: null,
  ...extra,
});
const base = (sections: SectionDiapoSource[], extra: Partial<MesseDiaposSource> = {}): MesseDiaposSource => ({
  titre: 'Fête',
  dateMesse: '2026-02-01',
  preambule: 'Préambule',
  aImage: true,
  sections,
  ...extra,
});
const resume = (m: MesseDiaposSource) => construireDiapos(m).diapos.map((d) => (d.type === 'texte' ? d.texte : d.type));

test('image+préambule, vide avant chaque section, vide final, refrain réaffiché', () => {
  const m = base([sec('Ouverture', { chant }), sec('Psaume', { texteLibre: 'Texte psaume' })]);
  assert.deepEqual(resume(m), [
    'image',
    'vide', 'Couplet un', 'Refrain', 'Couplet un', 'Refrain',
    'vide', 'Texte psaume',
    'vide',
  ]);
  assert.equal(construireDiapos(m).diapos[0]!.texte, 'Préambule');
});

test('« pas de dia » : ni diapositive ni vide ; section sans contenu : avertissement', () => {
  const m = base([
    sec('Psaume', { texteLibre: 'P' }),
    sec('Alléluia', { afficherDiapos: false }),
    sec('Credo'), // rien à afficher
    sec('Envoi', { texteLibre: 'E' }),
  ]);
  const r = construireDiapos(m);
  assert.deepEqual(r.diapos.map((d) => d.type), ['image', 'vide', 'texte', 'vide', 'texte', 'vide']);
  assert.equal(r.avertissements.length, 1);
  assert.match(r.avertissements[0]!, /Credo/);
});

test('texte libre : une diapositive par paragraphe ; texte pour les diapos prioritaire', () => {
  const m = base([sec('Credo', { texteLibre: 'Abrégé', texteDiapos: 'Para un\nsuite\n\nPara deux\n\nPara trois' })]);
  assert.deepEqual(resume(m), ['image', 'vide', 'Para un\nsuite', 'Para deux', 'Para trois', 'vide']);
});

test('sans image : préambule en diapositive de texte ; texte trop long découpé', () => {
  const long = Array.from({ length: 20 }, (_, i) => `L${i}`).join('\n');
  const r = construireDiapos(base([sec('Notre Père', { texteLibre: long })], { aImage: false }), { maxLignes: 14 });
  assert.equal(r.diapos[0]!.type, 'texte');
  assert.equal(r.diapos[0]!.texte, 'Préambule');
  assert.equal(r.diapos.filter((d) => d.type === 'texte').length, 3); // préambule + 2 morceaux de 10 lignes
  assert.equal(r.avertissements.length, 1);
});

test('PDF du diaporama : une page 4:3 par diapositive', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  );
  const diapos = construireDiapos(base([sec('Ouverture', { chant })])).diapos;
  const pdf = await genererDiaposPdf('Test', diapos, png);
  const txt = pdf.toString('latin1');
  assert.equal((txt.match(/\/Type \/Page\b/g) ?? []).length, diapos.length);
  assert.match(txt, /\/MediaBox \[0 0 720 540\]/);
});

test('image sans préambule : diapositive image sans texte', () => {
  const r = construireDiapos(base([sec('Psaume', { texteLibre: 'P' })], { preambule: null }));
  assert.deepEqual(r.diapos[0], { type: 'image', texte: null });
});

test('chant différent pour le diaporama (ex. Credo complet) ; la feuille garde le sien', () => {
  const complet = {
    titre: 'Credo complet',
    parties: [{ id: 9, type: 'autre' as const, numero: null, texte: 'Je crois en Dieu (version complète)' }],
    sequence: [9],
  };
  const r = resume(base([sec('Credo', { chant, chantDiapos: complet })], { aImage: false, preambule: null }));
  assert.deepEqual(r, ['vide', 'Je crois en Dieu (version complète)', 'vide']);
  const meme = resume(base([sec('Credo', { chant })], { aImage: false, preambule: null }));
  assert.deepEqual(meme, ['vide', 'Couplet un', 'Refrain', 'Couplet un', 'Refrain', 'vide']);
});

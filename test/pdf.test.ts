import test from 'node:test';
import assert from 'node:assert/strict';
import { genererFeuillePdf } from '../src/pdf/feuille';
import type { Bloc } from '../src/domain/feuille';

const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

test('PDF valide, accents inclus', async () => {
  const blocs: Bloc[] = [
    { style: 'titre', etiquette: null, texte: 'Fête – œuvre 01/02/2026', separateur: 'double' },
    { style: 'bloc', etiquette: 'Ouverture : couplet 1 :', texte: 'Éléphant à l\'été,\ncœur ouvert', separateur: 'simple' },
    { style: 'bloc', etiquette: 'Ouverture : refrain :', texte: '', separateur: 'double' },
  ];
  const pdf = await genererFeuillePdf('Test', blocs);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(pages(pdf), 1);
});

test('pagination : beaucoup de blocs donnent plusieurs pages', async () => {
  const blocs: Bloc[] = Array.from({ length: 120 }, (_, i) => ({
    style: 'bloc' as const,
    etiquette: `Section ${i} : couplet 1 :`,
    texte: 'Ligne une\nLigne deux\nLigne trois\nLigne quatre',
    separateur: 'double' as const,
  }));
  const pdf = await genererFeuillePdf('Test', blocs);
  assert.ok(pages(pdf) >= 3, `pages = ${pages(pdf)}`);
});

test('un bloc plus haut qu\'une colonne est écrit ligne à ligne', async () => {
  const geant: Bloc = { style: 'bloc', etiquette: 'Credo :', texte: Array.from({ length: 200 }, (_, i) => `Ligne ${i}`).join('\n'), separateur: 'double' };
  const pdf = await genererFeuillePdf('Test', [geant]);
  assert.ok(pages(pdf) >= 2);
});

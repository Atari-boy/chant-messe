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

test('diaporama : un PDF inséré est redimensionné en 4:3 entre deux diapositives', async () => {
  const { genererDiaposPdf } = await import('../src/pdf/diapos');
  const { PDFDocument } = await import('pdf-lib');
  const a4 = await PDFDocument.create();
  a4.addPage([595, 842]);
  a4.addPage([842, 595]);
  const insere = Buffer.from(await a4.save());
  const pdf = await genererDiaposPdf(
    'T',
    [{ type: 'texte', texte: 'avant' }, { type: 'pdf', texte: null, pdf_id: 7 }, { type: 'vide', texte: null }],
    null,
    {},
    new Map([[7, insere]]),
  );
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 4);
  for (const p of doc.getPages()) assert.deepEqual([p.getWidth(), p.getHeight()], [720, 540]);
  // uniquement des PDF
  const seul = await PDFDocument.load(await genererDiaposPdf('T', [{ type: 'pdf', texte: null, pdf_id: 7 }], null, {}, new Map([[7, insere]])));
  assert.equal(seul.getPageCount(), 2);
});

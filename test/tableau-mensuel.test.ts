import test from 'node:test';
import assert from 'node:assert/strict';
import { anneeLiturgique, construireTableau, titreAffiche } from '../src/domain/tableau-mensuel';
import { genererTableauPdf } from '../src/pdf/tableau';

test('année liturgique A/B/C, avec bascule au premier dimanche de l’Avent', () => {
  assert.equal(anneeLiturgique('2022-06-01'), 'C');
  assert.equal(anneeLiturgique('2023-06-01'), 'A');
  assert.equal(anneeLiturgique('2024-06-01'), 'B');
  assert.equal(anneeLiturgique('2027-01-03'), 'B');
  assert.equal(anneeLiturgique('2026-11-22'), 'A'); // Christ-Roi 2026 : encore l'année A
  assert.equal(anneeLiturgique('2026-11-29'), 'B'); // 1er dimanche de l'Avent 2026
  assert.equal(anneeLiturgique('2026-12-06'), 'B');
  assert.equal(anneeLiturgique('2023-12-03'), 'B'); // exemple de l'énoncé
  assert.equal(anneeLiturgique('2023-11-26'), 'A');
});

test('titreAffiche', () => {
  assert.equal(titreAffiche('FM, pas de dia'), 'FM');
  assert.equal(titreAffiche('Alléluia (feuille de chant)'), 'Alléluia');
});

const sec = (nom: string, chant_titre: string | null, extra = {}) => ({ nom, chant_titre, ...extra });

test('tableau : communs en en-tête, écarts en rouge, couplets sous le chant', async () => {
  const t = construireTableau([
    { titre: 'Baptême du Seigneur', date_messe: '2027-01-10', sections: [sec('Ouverture', 'Esprit de Lumière', { couplets: '1-3' }), sec('Kyrie', 'Richard'), sec('Alléluia', 'Alléluia (feuille de chant)'), sec('Communion', 'FM, pas de dia')] },
    { titre: 'Epiphanie', date_messe: '2027-01-03', sections: [sec('Ouverture', 'Debout Resplendis', { couplets: '1-2' }), sec('Kyrie', 'Richard'), sec('Psaume', null, { texte_libre: 'Toutes les nations' }), sec('Prières universelles', null, { texte_libre: 'Sur la terre' })] },
    { titre: '3ième Dim', date_messe: '2027-01-24', sections: [sec('Kyrie', 'Richard'), sec('Alléluia', 'Ta Parole est lumière')] },
  ]);
  assert.equal(t.titre, 'Chants des week-ends de Janvier 2027');
  assert.equal(t.annee_liturgique, 'B');
  assert.deepEqual(t.lignes.map((l) => l.date), ['3/1', '10/1', '24/1']);
  assert.equal(t.communs.find((c) => c.nom === 'Kyrie')?.titre, 'Richard');
  assert.equal(t.communs.find((c) => c.nom === 'Alléluia')?.titre, null);
  assert.deepEqual(t.lignes[2]!.particularites, ['Alléluia : Ta Parole est lumière']);
  assert.deepEqual(t.lignes[0]!.cellules[0]!.lignes, ['Debout Resplendis', '1-2']);
  assert.deepEqual(t.lignes[0]!.cellules[1]!.lignes, ['Toutes les nations']);
  assert.deepEqual(t.lignes[1]!.cellules[4]!.lignes, ['FM']);
  const pdf = await genererTableauPdf(t);
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
});

test('Communion (FM feuille de chant) s’affiche « FM » dans le tableau', () => {
  assert.equal(titreAffiche('Communion (FM feuille de chant)'), 'FM');
  assert.equal(titreAffiche('FM Je veux chanter'), 'FM Je veux chanter');
});

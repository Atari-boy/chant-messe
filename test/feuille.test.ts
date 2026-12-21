import test from 'node:test';
import assert from 'node:assert/strict';
import { construireFeuille, type MesseSource } from '../src/domain/feuille';

const messe: MesseSource = {
  titre: 'Fête test',
  dateMesse: '2026-02-01',
  preambule: 'Lorem ipsum\ndolor sit amet',
  sections: [
    {
      nom: 'Ouverture',
      texteLibre: null,
      chant: {
        titre: 'Chant A',
        parties: [
          { id: 1, type: 'couplet', numero: 1, texte: 'Texte couplet un' },
          { id: 2, type: 'refrain', numero: null, texte: 'Texte refrain' },
          { id: 3, type: 'couplet', numero: 2, texte: 'Texte couplet deux' },
        ],
        sequence: [1, 2, 3, 2],
      },
    },
    { nom: 'Psaume', texteLibre: 'Texte du psaume', chant: null },
    { nom: 'Credo', texteLibre: null, chant: null },
  ],
};

test('titre, préambule, étiquettes et refrain répété sans texte', () => {
  const { blocs, avertissements } = construireFeuille(messe);
  assert.deepEqual(blocs[0], { style: 'titre', etiquette: null, texte: 'Fête test 01/02/2026' });
  assert.equal(blocs[1]?.texte, 'Lorem ipsum\ndolor sit amet');
  assert.deepEqual(
    blocs.slice(2).map((b) => [b.etiquette, b.texte]),
    [
      ['Ouverture : couplet 1 :', 'Texte couplet un'],
      ['Ouverture : refrain :', 'Texte refrain'],
      ['Ouverture : couplet 2 :', 'Texte couplet deux'],
      ['Ouverture : refrain :', ''],
      ['Psaume :', 'Texte du psaume'],
    ],
  );
  assert.equal(avertissements.length, 1);
  assert.match(avertissements[0]!, /Credo/);
});

test('option repeterRefrain : le refrain est réimprimé', () => {
  const { blocs } = construireFeuille(messe, { repeterRefrain: true });
  const refrains = blocs.filter((b) => b.etiquette === 'Ouverture : refrain :');
  assert.deepEqual(refrains.map((b) => b.texte), ['Texte refrain', 'Texte refrain']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parserFeuille, rejoindreLignes } from '../src/import/parse-feuille';

const SECTIONS = ['Ouverture', 'Kyrie', 'Psaume', 'Alléluia', 'Credo', 'Notre Père'];

const TEXTE = `Fête test 01/02/2026 (v2)
Lorem ipsum dolor,
sit amet
Ouverture : couplet 1 :
Alpha beta,
gamma delta.
Ouverture : refrain :
Refrain un
suite du refrain
Ouverture : couplet 2 :
Epsilon zeta.
Ouverture : refrain :
Kyrie – Refrain :
Kyrie texte
Psaume :
Texte du psaume
Alléluia : pas de dia
Notre-Père:
Notre texte…
\f`;

test('titre, date et préambule', () => {
  const f = parserFeuille(TEXTE, SECTIONS);
  assert.equal(f.titre, 'Fête test');
  assert.equal(f.dateIso, '2026-02-01');
  assert.equal(f.preambule, 'Lorem ipsum dolor,\nsit amet');
});

test('chant à parties : séquence avec refrain répété', () => {
  const f = parserFeuille(TEXTE, SECTIONS);
  const o = f.sections.find((s) => s.nom === 'Ouverture')!;
  assert.deepEqual(o.sequence, ['c1', 'refrain', 'c2', 'refrain']);
  assert.deepEqual(o.parties.map((p) => p.cle), ['c1', 'refrain', 'c2']);
  assert.equal(o.parties[1]!.texte, 'Refrain un suite du refrain');
});

test('variantes d\'étiquette, texte libre, « pas de dia »', () => {
  const f = parserFeuille(TEXTE, SECTIONS);
  assert.equal(f.sections.find((s) => s.nom === 'Kyrie')!.sequence[0], 'refrain');
  assert.equal(f.sections.find((s) => s.nom === 'Psaume')!.texteLibre, 'Texte du psaume');
  const a = f.sections.find((s) => s.nom === 'Alléluia')!;
  assert.equal(a.afficherDiapos, false);
  assert.equal(a.texteLibre, null);
  assert.equal(f.sections.find((s) => s.nom === 'Notre Père')!.texteLibre, 'Notre texte…');
});

test('recollage des lignes coupées par la mise en page', () => {
  assert.equal(rejoindreLignes(['Qui demeure du', 'fruit.', 'Autre ligne,', 'Suite']), 'Qui demeure du fruit.\nAutre ligne,\nSuite');
});

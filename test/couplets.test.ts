import test from 'node:test';
import assert from 'node:assert/strict';
import { filtrerSequence, parserCouplets } from '../src/domain/couplets';

test('couplets : plage, liste, vide', () => {
  assert.deepEqual([...parserCouplets('1-2')!], [1, 2]);
  assert.deepEqual([...parserCouplets('1-3')!], [1, 3]); // pas une plage
  assert.deepEqual([...parserCouplets('6-7')!], [6, 7]);
  assert.deepEqual([...parserCouplets('1-7')!], [1, 7]);
  assert.deepEqual([...parserCouplets('1-2-3-4')!], [1, 2, 3, 4]);
  assert.deepEqual([...parserCouplets('1,3')!], [1, 3]);
  assert.equal(parserCouplets(''), null);
  assert.equal(parserCouplets(null), null);
  assert.equal(parserCouplets('abc'), null);
});

test('couplets : le refrain est toujours gardé', () => {
  const seq = [
    { type: 'couplet', numero: 1 },
    { type: 'refrain', numero: null },
    { type: 'couplet', numero: 2 },
    { type: 'refrain', numero: null },
    { type: 'couplet', numero: 3 },
  ];
  assert.equal(filtrerSequence(seq, parserCouplets('1-2')).length, 4);
  assert.equal(filtrerSequence(seq, parserCouplets('3')).length, 2);
  assert.equal(filtrerSequence(seq, null).length, 5);
});

test('couplets : les refrains ne s\'empilent pas quand des couplets sont retirés', () => {
  const c = (n: number) => ({ type: 'couplet', numero: n, id: `c${n}` });
  const r = { type: 'refrain', numero: null, id: 'r' };
  const seq = [c(1), r, c(2), r, c(3), r, c(4), r];
  const ids = (x: { id: string }[]) => x.map((p) => p.id).join(' ');
  assert.equal(ids(filtrerSequence(seq, parserCouplets('1-2'))), 'c1 r c2 r');
  assert.equal(ids(filtrerSequence(seq, parserCouplets('1-3'))), 'c1 r c3 r');
  assert.equal(ids(filtrerSequence(seq, parserCouplets('1-4'))), 'c1 r c4 r');
  assert.equal(ids(filtrerSequence(seq, null)), 'c1 r c2 r c3 r c4 r');
});

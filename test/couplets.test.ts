import test from 'node:test';
import assert from 'node:assert/strict';
import { filtrerSequence, parserCouplets } from '../src/domain/couplets';

test('couplets : plage, liste, vide', () => {
  assert.deepEqual([...parserCouplets('1-2')!], [1, 2]);
  assert.deepEqual([...parserCouplets('3-5')!], [3, 4, 5]);
  assert.deepEqual([...parserCouplets('1-7')!], [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([...parserCouplets('1-2-3')!], [1, 2, 3]);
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
  assert.equal(filtrerSequence(seq, parserCouplets('3-3')).length, 3);
  assert.equal(filtrerSequence(seq, null).length, 5);
});

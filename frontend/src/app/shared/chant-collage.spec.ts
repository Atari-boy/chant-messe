import { describe, expect, it } from 'vitest';
import { analyserChantCollage, ordreHabituel } from './chant-collage';

describe('analyserChantCollage', () => {
  it('lit refrain et couplets dans l\'ordre du texte, refrain répété sans texte', () => {
    const r = analyserChantCollage(
      ['Refrain :', 'Lorem ipsum', 'dolor sit', '', 'Couplet 1 :', 'Alpha beta', '', 'Refrain :', '', 'Couplet 2 :', 'Gamma delta', 'Refrain :'].join('\n'),
    );
    expect(r.sequence).toEqual(['refrain', 'c1', 'refrain', 'c2', 'refrain']);
    expect(r.parties.map((p) => [p.cle, p.type, p.numero, p.texte])).toEqual([
      ['refrain', 'refrain', null, 'Lorem ipsum\ndolor sit'],
      ['c1', 'couplet', 1, 'Alpha beta'],
      ['c2', 'couplet', 2, 'Gamma delta'],
    ]);
    expect(r.avertissements).toEqual([]);
  });

  it('accepte le nom de section devant l\'étiquette et les couplets sans numéro', () => {
    const r = analyserChantCollage('Ouverture : couplet 1 :\nUn\nCouplet\nDeux\nCouplet :\nTrois');
    expect(r.sequence).toEqual(['c1', 'c2', 'c3']);
    expect(r.parties.map((p) => p.texte)).toEqual(['Un', 'Deux', 'Trois']);
  });

  it('refrain qui revient avec un autre texte : avertissement, premier texte gardé', () => {
    const r = analyserChantCollage('Refrain :\nA\nCouplet 1 :\nB\nRefrain :\nC');
    expect(r.parties[0]!.texte).toBe('A');
    expect(r.avertissements.length).toBe(1);
  });

  it('sans étiquette : tout le texte devient le couplet 1', () => {
    const r = analyserChantCollage('Juste des paroles\nsur deux lignes');
    expect(r.sequence).toEqual(['c1']);
    expect(r.parties[0]!.texte).toBe('Juste des paroles\nsur deux lignes');
  });

  it('étiquette sans texte (jamais renseignée) : ignorée avec avertissement', () => {
    const r = analyserChantCollage('Couplet 1 :\nTexte\nCouplet 2 :');
    expect(r.sequence).toEqual(['c1']);
    expect(r.avertissements.length).toBe(1);
  });
});

describe('ordreHabituel', () => {
  const p = (cle: string, type: 'refrain' | 'couplet', numero: number | null) => ({ cle, type, numero, texte: 'x' });
  const parties = [p('c2', 'couplet', 2), p('refrain', 'refrain', null), p('c1', 'couplet', 1)];
  it('commence par le refrain', () => {
    expect(ordreHabituel(parties, true)).toEqual(['refrain', 'c1', 'refrain', 'c2', 'refrain']);
  });
  it('commence par le premier couplet', () => {
    expect(ordreHabituel(parties, false)).toEqual(['c1', 'refrain', 'c2', 'refrain']);
  });
  it('sans refrain : les couplets seuls', () => {
    expect(ordreHabituel([p('c1', 'couplet', 1), p('c2', 'couplet', 2)], true)).toEqual(['c1', 'c2']);
  });
});

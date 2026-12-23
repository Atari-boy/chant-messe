import { describe, expect, it } from 'vitest';
import { dateLongue, prochainDimanche } from './dates';

describe('dates', () => {
  it('prochain dimanche : un dimanche reste le même jour', () => {
    expect(prochainDimanche(new Date(2026, 11, 27))).toBe('2026-12-27'); // dimanche
  });
  it('prochain dimanche : depuis un lundi', () => {
    expect(prochainDimanche(new Date(2026, 11, 21))).toBe('2026-12-27');
  });
  it('prochain dimanche : passage d\'année', () => {
    expect(prochainDimanche(new Date(2026, 11, 29))).toBe('2027-01-03');
  });
  it('date longue sans décalage de fuseau', () => {
    expect(dateLongue('2026-12-27')).toContain('27');
    expect(dateLongue('2026-12-27')).toContain('2026');
  });
});

import { nomPdfDiapos, nomPdfFeuille } from './dates';
describe('nomPdfFeuille', () => {
  it('DC + date AAAAMMJJ + titre', () => {
    expect(nomPdfFeuille('Sainte Famille', '2027-03-01')).toBe('DC 20270301 Sainte Famille');
  });
  it('retire les caractères interdits dans un nom de fichier', () => {
    expect(nomPdfFeuille('Noël : messe/nuit', '2026-12-24')).toBe('DC 20261224 Noël messenuit');
  });
});

describe('nomPdfDiapos', () => {
  it('titre + date AAAA-MM-JJ', () => {
    expect(nomPdfDiapos('Sainte Famille', '2027-03-01')).toBe('Sainte Famille 2027-03-01');
  });
});

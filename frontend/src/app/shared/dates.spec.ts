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

import { ajouterJours, nomPdfDiapos, nomPdfFeuille } from './dates';
describe('nomPdfFeuille', () => {
  it('titre + date AAAA-MM-JJ, comme le diaporama', () => {
    expect(nomPdfFeuille('Sainte Famille', '2027-03-01')).toBe('Sainte Famille 2027-03-01');
  });
  it('retire les caractères interdits dans un nom de fichier', () => {
    expect(nomPdfFeuille('Noël : messe/nuit', '2026-12-24')).toBe('Noël messenuit 2026-12-24');
  });
});

describe('nomPdfDiapos', () => {
  it('titre + date AAAA-MM-JJ', () => {
    expect(nomPdfDiapos('Sainte Famille', '2027-03-01')).toBe('Sainte Famille 2027-03-01');
  });
});

describe('ajouterJours', () => {
  it('ajoute des jours en passant les fins de mois et d\'année', () => {
    expect(ajouterJours('2026-12-27', 7)).toBe('2027-01-03');
    expect(ajouterJours('2027-02-28', 7)).toBe('2027-03-07');
  });
});

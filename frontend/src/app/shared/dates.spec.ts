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

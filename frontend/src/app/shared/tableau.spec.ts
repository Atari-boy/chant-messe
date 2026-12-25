import { describe, expect, it } from 'vitest';
import { CaseTableau, MesseTableau, TableauMensuel, candidats, casesDeLaMesse, similitude } from './tableau';

const cas = (section: string, texte: string, extra: Partial<CaseTableau> = {}): CaseTableau => ({
  section, nature: texte ? 'chant' : 'vide', texte, couplets: null, note: null, idem_mois: null, ...extra,
});
const messe = (extra: Partial<MesseTableau> = {}): MesseTableau => ({ date: '2027-03-07', titre: 'M', commun_mois: null, cases: [cas('Ouverture', 'A')], communs_propres: [], ...extra });
const table = (mois: number, communs: CaseTableau[], messes: MesseTableau[] = []): TableauMensuel => ({ mois, annee: 2027, communs, messes, avertissements: [] });

describe('similitude', () => {
  it('ignore accents, casse, ponctuation et espaces coupés', () => {
    expect(similitude('Souffle imprévisibl e', 'Souffle imprévisible')).toBe(1);
    expect(similitude('Debout Resplendis', 'Debout, resplendis !')).toBe(1);
    expect(similitude('Pain des merveilles', 'Gloire à Dieu')).toBeLessThan(0.5);
  });
  it('propose les titres proches, du plus proche au plus éloigné', () => {
    const r = candidats('Peuple de Lumière', [{ id: 1, titre: 'Peuple de lumière' }, { id: 2, titre: 'Peuple fidèle' }, { id: 3, titre: 'Autre' }]);
    expect(r[0]!.id).toBe(1);
    expect(r.some((c) => c.id === 3)).toBe(false);
  });
});

describe('casesDeLaMesse', () => {
  it('ajoute les communs du mois dans l\'ordre de la messe', () => {
    const t = table(2, [cas('Kyrie', 'Jésus berger'), cas('Sanctus', 'Simplon')]);
    const r = casesDeLaMesse(t, messe(), [t]);
    expect(r.map((c) => c.section)).toEqual(['Ouverture', 'Kyrie', 'Sanctus']);
  });
  it('« Voir le commun de Janvier » prend ceux de janvier', () => {
    const jan = table(1, [cas('Kyrie', 'Richard')]);
    const fev = table(2, [cas('Kyrie', 'Jésus berger')]);
    expect(casesDeLaMesse(fev, messe({ commun_mois: 1 }), [jan, fev]).find((c) => c.section === 'Kyrie')!.texte).toBe('Richard');
    expect(casesDeLaMesse(fev, messe({ commun_mois: 1 }), [fev]).find((c) => c.section === 'Kyrie')!.nature).toBe('a_preciser');
  });
  it('« IDEM FEVRIER » reprend le chant de février ; sans février, signalé', () => {
    const fev = table(2, [cas('Kyrie', 'Jésus berger')]);
    const mars = table(3, [cas('Kyrie', '', { nature: 'a_preciser', note: 'idem FEVRIER', idem_mois: 2 })]);
    expect(casesDeLaMesse(mars, messe(), [fev, mars]).find((c) => c.section === 'Kyrie')!.texte).toBe('Jésus berger');
    const seul = casesDeLaMesse(mars, messe(), [mars]).find((c) => c.section === 'Kyrie')!;
    expect(seul.nature).toBe('a_preciser');
    expect(seul.note).toMatch(/non fourni/);
  });
  it('un chant commun propre à la messe remplace celui du mois', () => {
    const t = table(1, [cas('Alléluia', 'africain')]);
    const m = messe({ communs_propres: [cas('Alléluia', 'Ta Parole est lumière')] });
    expect(casesDeLaMesse(t, m, [t]).find((c) => c.section === 'Alléluia')!.texte).toBe('Ta Parole est lumière');
  });
});

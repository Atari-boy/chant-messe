import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { interpreterTableau, lireCommuns, lireCase, paques } from '../src/import/parse-tableau';
import { extraireGrille } from '../src/import/tableau-pdf';

const lire = async (nom: string) =>
  interpreterTableau(await extraireGrille(new Uint8Array(readFileSync(new URL(`./fixtures/${nom}.pdf.fixture`, import.meta.url)))));

test('février 2027 : commun, dates, couplets, Mercredi des Cendres, « Voir le commun de Janvier »', async () => {
  const t = await lire('fevrier-2027');
  assert.equal(t.mois, 2);
  assert.equal(t.annee, 2027);
  assert.deepEqual(
    t.communs.map((c) => [c.section, c.nature, c.texte]),
    [
      ['Kyrie', 'chant', 'Jésus berger'],
      ['Gloria', 'vide', ''],
      ['Alléluia', 'chant', 'Ta parole Seigneur est vérité'],
      ['Sanctus', 'chant', 'Louange eucharistique'],
      ['Anamnèse', 'chant', 'Louange eucharistique'],
      ['Agneau de Dieu', 'chant', 'Simplon'],
    ],
  );
  assert.equal(t.messes.length, 5);
  assert.deepEqual(t.messes.map((m) => m.date), ['2027-02-07', '2027-02-10', '2027-02-14', '2027-02-21', '2027-02-28']);
  assert.equal(t.messes[0]!.commun_mois, 1);
  assert.equal(t.messes[1]!.titre, 'Mercredi des Cendres');
  const ouv = t.messes[0]!.cases[0]!;
  assert.deepEqual([ouv.section, ouv.texte, ouv.couplets], ['Ouverture', 'Chantez, priez', '1-7']);
  const psaume = t.messes[0]!.cases[1]!;
  assert.equal(psaume.nature, 'texte');
  assert.equal(psaume.texte, 'Bénissons le Seigneur qui guérit nos blessures');
  const comm = t.messes[2]!.cases.find((c) => c.section === 'Communion')!;
  assert.equal(comm.nature, 'chant');
  assert.equal(comm.texte, 'FM, pas de dia');
  assert.match(comm.note ?? '', /fond musical/);
  assert.equal(t.messes[3]!.cases.at(-1)!.couplets, '3-4');
});

test('décembre 2026 : colonne Psaume sans titre, « idem », date de novembre', async () => {
  const t = await lire('decembre-2026');
  assert.equal(t.mois, 12);
  assert.equal(t.messes[0]!.date, '2026-11-29');
  assert.equal(t.messes[0]!.cases[1]!.section, 'Psaume');
  const pu = t.messes[1]!.cases.find((c) => c.section === 'Prières universelles')!;
  assert.equal(pu.nature, 'texte');
  assert.equal(pu.texte, 'Viens Emmanuel, viens, viens nous sauver');
  assert.match(pu.note ?? '', /idem/);
  assert.equal(t.messes.at(-1)!.titre, 'Sainte famille');
});

test('janvier 2027 : Alléluia propre à une messe, liste de couplets', async () => {
  const t = await lire('janvier-2027');
  const parole = t.messes.find((m) => m.date === '2027-01-24')!;
  assert.deepEqual(parole.communs_propres.map((c) => [c.section, c.texte]), [['Alléluia', 'Ta Parole est lumière']]);
  assert.equal(parole.titre, '3ième Dim Dimanche de la Parole');
  assert.equal(t.messes[1]!.cases.find((c) => c.section === 'Offertoire')!.couplets, '1-2-3');
});

test('mars 2027 : « IDEM FEVRIER », valeurs vides, ligne sans chants', async () => {
  const t = await lire('mars-2027');
  const kyrie = t.communs.find((c) => c.section === 'Kyrie')!;
  assert.equal(kyrie.idem_mois, 2);
  assert.equal(t.communs.find((c) => c.section === 'Gloria')!.nature, 'vide');
  assert.equal(t.communs.find((c) => c.section === 'Sanctus')!.nature, 'a_preciser');
  assert.equal(t.messes.length, 3);
  assert.ok(t.messes[2]!.cases.every((c) => c.nature === 'vide'));
});

test('lireCommuns et lireCase : cas particuliers', () => {
  const c = lireCommuns("Kyrie : Richard - Gloria : Gloire à Dieu dans le ciel - Alléluia : africain Sanctus : Dieu de l’alliance – Anamnèse : St Boniface – Agnus Dei : C19-16 Toi l’Agneau de Dieu");
  assert.equal(c[5]!.texte, "C19-16 Toi l'Agneau de Dieu");
  assert.equal(lireCase('Envoi', 'chant', ['Marie', 'douce', 'lumière', '3-4']).couplets, '3-4');
  assert.equal(lireCase('Envoi', 'chant', ['Approchons-', 'nous']).texte, 'Approchons-nous');
  assert.equal(paques(2027), '2027-03-28');
});

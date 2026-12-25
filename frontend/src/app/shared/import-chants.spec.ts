import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { lignesDepuisDocx } from './docx';
import { construireJournal, analyserFichierChant, cleTitre, fusionnerDoublons, nettoyerLignes, sectionDuDossier, titreDepuisNomFichier } from './import-chants';

const docx = (paragraphes: string[]) => {
  const corps = paragraphes
    .map((p) => `<w:p><w:r>${p.split('\n').map((l, i) => (i ? '<w:br/>' : '') + `<w:t xml:space="preserve">${l}</w:t>`).join('')}</w:r></w:p>`)
    .join('');
  const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${corps}</w:body></w:document>`;
  return zipSync({ 'word/document.xml': strToU8(xml) });
};

describe('lignesDepuisDocx', () => {
  it('lit paragraphes et retours à la ligne', () => {
    expect(lignesDepuisDocx(docx(['a', 'b\nc']))).toEqual(['a', 'b', 'c']);
  });
  it('refuse un fichier qui n\'est pas un docx', () => {
    expect(() => lignesDepuisDocx(strToU8('pas un zip'))).toThrow(/docx/);
  });
});

describe('titres et sections', () => {
  it('déduit la section du dossier', () => {
    expect(sectionDuDossier('7-offertoire')).toBe('Offertoire');
    expect(sectionDuDossier('5b- Acclamation à l_Évangile carême')).toBe('Alléluia');
    expect(sectionDuDossier('9b-Notre Père')).toBe('Notre Père');
    expect(sectionDuDossier('6-prières universelles')).toBe('Prières universelles');
    expect(sectionDuDossier('16- Baptême')).toBeNull();
    expect(sectionDuDossier('11d-Annonces')).toBeNull();
  });
  it('rétablit apostrophes et virgules, signale le reste', () => {
    expect(titreDepuisNomFichier('1-ouverture-Aujourd_hui s_est levée la lumière.docx', '1-ouverture')).toEqual({
      titre: "Aujourd'hui s'est levée la lumière",
      douteux: false,
    });
    expect(titreDepuisNomFichier('1-ouverture-A l_image de ton amour_.docx', '1-ouverture')).toEqual({ titre: "A l'image de ton amour", douteux: true });
    expect(titreDepuisNomFichier('2a-kyrie-J_sus__verbe de Dieu.docx', '2a-kyrie')).toEqual({ titre: 'J?sus, verbe de Dieu', douteux: true });
    expect(titreDepuisNomFichier('1-ouverture-Dieu qui nous appelles-  k158.docx', '1-ouverture').titre).toBe('Dieu qui nous appelles');
    expect(titreDepuisNomFichier('11-communion-Pain de vie (1).docx', '11-communion').titre).toBe('Pain de vie');
  });
  it('clé de titre insensible aux accents et à la casse', () => {
    expect(cleTitre('Dieu nous a tous appelés')).toBe(cleTitre('DIEU NOUS A TOUS APPELES !'));
  });
});

describe('analyserFichierChant', () => {
  it('ouverture : refrain et couplets dans l\'ordre, refrains répétés', () => {
    const lignes = [
      '1-ouverture:',
      '\tOuverture\u00a0: couplet 1',
      '\tDebout resplendis,\nEt sur toi la gloire. (Bis)',
      '\t\t',
      '\tOuverture\u00a0: refrain\nJérusalem, Jérusalem,\nChante et danse !',
      '\t\t\nOuverture\u00a0: couplet 2\nToutes les nations ',
      '\tVers ta lumière,',
      '\tOuverture\u00a0: refrain',
      '\tOuverture\u00a0: couplet 3\nLes fils d\'étrangers',
      '\tOuverture\u00a0: refrain\u00a0:',
    ].flatMap((p) => p.split('\n'));
    const r = analyserFichierChant('chants/1-ouverture/1-ouverture-Debout resplendis.docx', lignes);
    expect(r.titre).toBe('Debout resplendis');
    expect(r.sections).toEqual(['Ouverture']);
    expect(r.sequence).toEqual(['c1', 'refrain', 'c2', 'refrain', 'c3', 'refrain']);
    expect(r.parties.find((p) => p.cle === 'c2')!.texte).toBe('Toutes les nations\nVers ta lumière,');
    expect(r.avertissements).toEqual([]);
  });
  it('texte sans étiquette : un seul bloc, nom de section seul ignoré', () => {
    const r = analyserFichierChant('x/3-Gloria/3-Gloria-Gloria de Taizé.docx', ['3-Gloria:', '', '\tGloria\u00a0:', '\tGloria, Gloria\u00a0!', '\tAlleluia\u00a0!']);
    expect(r.sequence).toEqual(['c1']);
    expect(r.parties[0]!.texte).toBe('Gloria, Gloria !\nAlleluia !');
    expect(r.sections).toEqual(['Gloria']);
  });
  it('contrechant : avertissement', () => {
    const r = analyserFichierChant('x/7-offertoire/7-offertoire-Ce que Dieu a choisi.docx', ['7-offertoire:', 'Offertoire :', 'A', '', 'Contrechant :', 'B']);
    expect(r.avertissements.join()).toMatch(/Contrechant/);
  });
  it('nettoyerLignes retire espaces insécables avant virgule', () => {
    expect(nettoyerLignes(['9-Anamnèse:', '\tNous annonçons ta mort\u00a0, Seigneur'])).toEqual(['Nous annonçons ta mort, Seigneur']);
  });
});

describe('fond musical', () => {
  it('« FM, pas de dia » sans paroles : chant créé avec le texte FM', () => {
    const r = analyserFichierChant('x/11-communion/11-communion-FM, pas de dia.docx', ['11-communion:']);
    expect(r.titre).toBe('FM, pas de dia');
    expect(r.parties.map((p) => p.texte)).toEqual(['FM']);
    expect(r.sections).toEqual(['Communion']);
  });
});

describe('fusionnerDoublons', () => {
  it('un même chant dans plusieurs dossiers : sections réunies', () => {
    const a = analyserFichierChant('x/1-ouverture/1-ouverture-Dieu nous a tous appelés.docx', ['Texte']);
    const b = analyserFichierChant('x/12-Envoi/12-Envoi-Dieu nous a tous appelés.docx', ['Texte']);
    const r = fusionnerDoublons([a, b]);
    expect(r.length).toBe(1);
    expect(r[0]!.sections).toEqual(['Ouverture', 'Envoi']);
    expect(r[0]!.sources.length).toBe(2);
    expect(r[0]!.avertissements).toEqual([]);
  });
  it('textes différents : avertissement', () => {
    const a = analyserFichierChant('x/1-ouverture/1-ouverture-Chant.docx', ['Un']);
    const b = analyserFichierChant('x/12-Envoi/12-Envoi-Chant.docx', ['Deux']);
    expect(fusionnerDoublons([a, b])[0]!.avertissements.length).toBe(1);
  });
});

describe('construireJournal', () => {
  it('liste les chants à vérifier et les fichiers ignorés', () => {
    const c = analyserFichierChant('x/3-Gloria/3-Gloria-gloria de Taiz_.docx', ['Gloria !']);
    const ok = analyserFichierChant('x/1-ouverture/1-ouverture-Bon chant.docx', ['Texte']);
    const j = construireJournal(
      [
        { titre: 'gloria de Taizé', chant: c, etat: 'ok', retenu: false, existe: false, message: '' },
        { titre: 'Bon chant', chant: ok, etat: 'ok', retenu: false, existe: false, message: '' },
      ],
      ['a.pdf — pas un document Word (.docx)'],
      new Date('2026-12-23T12:00:00Z'),
    );
    expect(j).toContain('gloria de Taizé (titre détecté : « gloria de Taiz »)');
    expect(j).toContain('Titre à vérifier');
    expect(j).not.toContain('Bon chant [');
    expect(j).toContain('- a.pdf');
    expect(j).toContain('1 à vérifier');
  });
});

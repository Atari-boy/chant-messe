/**
 * Interprétation d'un tableau mensuel des chants (grille déjà extraite du PDF, voir tableau-pdf.ts).
 *
 * Le tableau donne, pour chaque messe : date, nom du jour, puis une case par section
 * (Ouverture, Psaume, Prière universelle, Offertoire, Communion, Envoi). Sous un chant, « 1-2 »
 * ou « 3-5 » = couplets à chanter. Au-dessus du tableau : les chants communs du mois
 * (Kyrie, Gloria, Alléluia, Sanctus, Anamnèse, Agnus Dei).
 */
import type { GrilleTableau } from './tableau-pdf';

export type NatureCase = 'chant' | 'texte' | 'vide' | 'a_preciser';

export interface CaseTableau {
  section: string;
  nature: NatureCase;
  /** Titre du chant, ou texte (refrain du psaume, de la prière universelle). */
  texte: string;
  couplets: string | null;
  /** Remarque à l'attention de l'utilisateur (« FM », « idem Février »…). */
  note: string | null;
  /** « IDEM FEVRIER » : numéro du mois (1-12) dont il faut reprendre cette case. */
  idem_mois: number | null;
}

export interface MesseTableau {
  date: string | null;
  titre: string;
  /** « Voir le commun de Janvier » : numéro du mois dont on reprend les chants communs. */
  commun_mois: number | null;
  cases: CaseTableau[];
  /** Chants communs propres à cette messe (ex. « Alleluia : Ta Parole est lumière » dans la case de la date). */
  communs_propres: CaseTableau[];
}

export interface TableauMensuel {
  mois: number | null;
  annee: number | null;
  communs: CaseTableau[];
  messes: MesseTableau[];
  avertissements: string[];
}

export const MOIS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];
export const NOM_MOIS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const numeroMois = (nom: string): number | null => {
  const i = MOIS.indexOf(sansAccent(nom).trim());
  return i < 0 ? null : i + 1;
};

const COLONNES: [RegExp, string, 'chant' | 'texte'][] = [
  [/ouverture/, 'Ouverture', 'chant'],
  [/psaume/, 'Psaume', 'texte'],
  [/priere/, 'Prières universelles', 'texte'],
  [/offertoire/, 'Offertoire', 'chant'],
  [/communion/, 'Communion', 'chant'],
  [/envoi/, 'Envoi', 'chant'],
];
const ORDRE_COLONNES = COLONNES.map(([, nom, nature]) => ({ nom, nature }));

/** « S » = Seigneur dans le tableau. */
export const developper = (t: string) => t.replace(/(?<![\p{L}\d'’])S(?![\p{L}\d])/gu, 'Seigneur');

/** Assemble les lignes d'une cellule (un tiret en fin de ligne recolle le mot suivant). */
export function assembler(lignes: string[]): string {
  let t = '';
  for (const l of lignes) t = t === '' ? l : /-$/.test(t) && /^\p{Ll}/u.test(l) ? t + l : t + ' ' + l;
  return t.replace(/\s+/g, ' ').trim();
}

const COUPLETS_FIN = /\s+(\d{1,2}(?:\s*[-–,]\s*\d{1,2})+)\s*$/;

export function lireCase(section: string, nature: 'chant' | 'texte', lignes: string[]): CaseTableau {
  const base: CaseTableau = { section, nature: 'vide', texte: '', couplets: null, note: null, idem_mois: null };
  let t = assembler(lignes);
  if (t === '') return base;
  if (/^idem$/i.test(t)) return { ...base, nature: 'a_preciser', note: 'idem' };
  // FM = fond musical (Communion) : chant de la bibliothèque « FM, pas de dia »
  if (/^FM$/i.test(t)) return { ...base, nature: 'chant', texte: 'FM, pas de dia', note: 'FM = fond musical, sans diapositive' };
  const note: string | null = null;
  if (nature === 'texte') return { ...base, nature: 'texte', texte: developper(t), note };
  let couplets: string | null = null;
  const c = COUPLETS_FIN.exec(t);
  if (c) {
    couplets = c[1]!.replace(/\s+/g, '').replace(/–/g, '-');
    t = t.slice(0, c.index).trim();
  }
  return { ...base, nature: 'chant', texte: developper(t).replace(/[.\s]+$/, ''), couplets, note };
}

const SECTIONS_COMMUNES: [RegExp, string, boolean][] = [
  // [reconnaissance, nom de section, une valeur vide veut dire « pas de chant » (sinon : non précisé)]
  [/kyrie/, 'Kyrie', false],
  [/gloria/, 'Gloria', true],
  [/all[ée]luia/, 'Alléluia', true],
  [/sanctus/, 'Sanctus', false],
  [/anamn[èe]se/, 'Anamnèse', false],
  [/agnus\s*dei|agneau/, 'Agneau de Dieu', false],
];

/** « Kyrie : X - Pas de Gloria Pas d'Alléluia, mais : Y  Sanctus : … » → une case par section commune. */
export function lireCommuns(texte: string): CaseTableau[] {
  const t = texte.replace(/\s+/g, ' ').replace(/[’]/g, "'");
  const re = /(Pas d(?:e|')\s*)?(Kyrie|Gloria|All[ée]luia|Sanctus|Anamn[èe]se|Agnus Dei)\s*:?/gi;
  const reperes = [...t.matchAll(re)];
  const res: CaseTableau[] = [];
  for (const [i, m] of reperes.entries()) {
    const suite = t.slice(m.index! + m[0].length, reperes[i + 1]?.index ?? t.length);
    const def = SECTIONS_COMMUNES.find(([r]) => r.test(m[2]!.toLowerCase()))!;
    const base: CaseTableau = { section: def[1], nature: 'vide', texte: '', couplets: null, note: null, idem_mois: null };
    let valeur = suite.replace(/^[\s,.]*mais\s*:?/i, '').replace(/^[\s:–—-]+|[\s–—-]+$/g, '');
    if (/^[-–—\s]*$/.test(valeur)) valeur = '';
    if (m[1]) {
      // « Pas de Gloria » : rien ; « Pas d'Alléluia, mais : X » : X remplace l'Alléluia
      res.push(valeur ? { ...base, nature: 'chant', texte: developper(valeur) } : base);
      continue;
    }
    if (valeur === '') {
      res.push(def[2] ? base : { ...base, nature: 'a_preciser', note: 'non précisé dans le tableau' });
      continue;
    }
    const idem = /^idem\s+(\p{L}+)$/iu.exec(valeur);
    if (idem) {
      const mois = numeroMois(idem[1]!);
      res.push({ ...base, nature: 'a_preciser', note: `idem ${idem[1]}`, idem_mois: mois });
      continue;
    }
    res.push({ ...base, nature: 'chant', texte: developper(valeur) });
  }
  return res;
}

/** Dimanche de Pâques (algorithme de Meeus/Jones/Butcher), AAAA-MM-JJ. */
export function paques(annee: number): string {
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  return `${annee}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

function ajouterJours(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function lireCelluleDate(lignes: string[], mois: number | null, annee: number | null) {
  let t = assembler(lignes);
  let date: string | null = null;
  const d = /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(t);
  if (d) {
    const jour = Number(d[1]);
    const m = Number(d[2]);
    let y = annee;
    if (y != null && mois != null) y = m > mois + 6 ? y - 1 : m < mois - 6 ? y + 1 : y;
    if (y != null) date = `${y}-${String(m).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
    t = (t.slice(0, d.index) + ' ' + t.slice(d.index + d[0].length)).trim();
  }
  let commun_mois: number | null = null;
  const vc = /Voir le commun de\s+(\p{L}+)/iu.exec(t);
  if (vc) {
    commun_mois = numeroMois(vc[1]!);
    t = t.replace(vc[0], ' ');
  }
  // chants communs propres à cette messe : « Alleluia : « Ta Parole est lumière » »
  let communs_propres: CaseTableau[] = [];
  const i = t.search(/\b(Kyrie|Gloria|All[ée]luia|Sanctus|Anamn[èe]se|Agnus Dei)\s*:/i);
  if (i >= 0) {
    communs_propres = lireCommuns(t.slice(i).replace(/[«»"]/g, ' ')).filter((c) => c.nature !== 'vide' || /Pas d/i.test(t.slice(i)));
    t = t.slice(0, i);
  }
  const titre = t.replace(/\s+/g, ' ').replace(/^Ste\b/, 'Sainte').trim();
  return { date, titre, commun_mois, communs_propres };
}

export function interpreterTableau(grille: GrilleTableau): TableauMensuel {
  const avertissements: string[] = [];
  const entete = grille.horsTableau.join(' ');
  const mm = new RegExp(`(${MOIS.map((m) => m.replace('fevrier', 'f[ée]vrier').replace('decembre', 'd[ée]cembre').replace('aout', 'ao[uû]t')).join('|')})\\s+(\\d{4})`, 'i').exec(entete);
  const mois = mm ? numeroMois(mm[1]!) : null;
  let annee = mm ? Number(mm[2]) : null;
  if (!mm) avertissements.push('Mois et année introuvables dans le titre du tableau.');
  const communs = lireCommuns(grille.horsTableau.slice(1).join(' '));
  if (communs.length === 0) avertissements.push('Chants communs (Kyrie, Gloria…) introuvables au-dessus du tableau.');

  const [entetes, ...rangs] = grille.lignes;
  if (!entetes) throw new Error('Tableau vide.');
  if (annee == null) annee = Number(assembler(entetes[0] ?? []).match(/\d{4}/)?.[0]) || null;
  // colonnes : par leur titre, sinon (titre absent) dans l'ordre habituel
  const nbDonnees = entetes.length - 1;
  const colonnes = entetes.slice(1).map((c, i) => {
    const t = sansAccent(assembler(c));
    const connue = COLONNES.find(([re]) => re.test(t));
    if (connue) return { nom: connue[1], nature: connue[2] };
    if (nbDonnees === ORDRE_COLONNES.length) return ORDRE_COLONNES[i]!;
    avertissements.push(`Colonne n° ${i + 2} non reconnue : ignorée.`);
    return null;
  });

  const messes: MesseTableau[] = [];
  for (const rang of rangs) {
    if (rang.every((c) => c.length === 0)) continue;
    const { date, titre, commun_mois, communs_propres } = lireCelluleDate(rang[0] ?? [], mois, annee);
    let d = date;
    if (!d && /cendres/i.test(titre) && annee) d = ajouterJours(paques(annee), -46);
    const cases: CaseTableau[] = [];
    colonnes.forEach((col, i) => {
      if (col) cases.push(lireCase(col.nom, col.nature as 'chant' | 'texte', rang[i + 1] ?? []));
    });
    messes.push({ date: d, titre, commun_mois, cases, communs_propres });
  }
  // « idem » : même case que la messe précédente
  messes.forEach((m, k) => {
    for (const c of m.cases) {
      if (c.note !== 'idem') continue;
      const prec = k > 0 ? messes[k - 1]!.cases.find((x) => x.section === c.section) : undefined;
      if (prec && prec.nature !== 'vide' && prec.nature !== 'a_preciser') Object.assign(c, { ...prec, note: 'idem (repris de la messe précédente)' });
      else c.note = 'idem : rien à reprendre';
    }
  });
  if (messes.length === 0) avertissements.push('Aucune messe trouvée dans le tableau.');
  return { mois, annee, communs, messes, avertissements };
}

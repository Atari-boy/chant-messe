import { cleTitre } from './import-chants';

export type NatureCase = 'chant' | 'texte' | 'vide' | 'a_preciser';

export interface CaseTableau {
  section: string;
  nature: NatureCase;
  texte: string;
  couplets: string | null;
  note: string | null;
  idem_mois: number | null;
}

export interface MesseTableau {
  date: string | null;
  titre: string;
  commun_mois: number | null;
  cases: CaseTableau[];
  communs_propres: CaseTableau[];
}

export interface TableauMensuel {
  mois: number | null;
  annee: number | null;
  communs: CaseTableau[];
  messes: MesseTableau[];
  avertissements: string[];
  /** nom du fichier d'origine (ajouté côté interface) */
  fichier?: string;
}

/** Ordre des sections d'une messe (celui du canevas « Messe ordinaire »). */
const ORDRE = ['Ouverture', 'Kyrie', 'Gloria', 'Psaume', 'Alléluia', 'Prières universelles', 'Offertoire', 'Sanctus', 'Anamnèse', 'Agneau de Dieu', 'Communion', 'Envoi'];
const COMMUNES = new Set(['Kyrie', 'Gloria', 'Alléluia', 'Sanctus', 'Anamnèse', 'Agneau de Dieu']);

/**
 * Cases d'une messe, dans l'ordre de la messe : colonnes du tableau + chants communs du mois
 * (ou du mois indiqué par « Voir le commun de… »), avec les cas propres à la messe et les « IDEM mois ».
 */
export function casesDeLaMesse(table: TableauMensuel, messe: MesseTableau, tables: TableauMensuel[]): CaseTableau[] {
  const parMois = (m: number | null) => (m == null ? undefined : tables.find((t) => t.mois === m));
  const sourceCommuns = messe.commun_mois != null ? parMois(messe.commun_mois) : table;
  const res = new Map<string, CaseTableau>();
  for (const c of messe.cases) res.set(c.section, c);
  if (!sourceCommuns) {
    for (const s of COMMUNES) {
      res.set(s, { section: s, nature: 'a_preciser', texte: '', couplets: null, note: `tableau du mois de référence non fourni`, idem_mois: null });
    }
  } else {
    for (const c of sourceCommuns.communs) res.set(c.section, resoudreIdem(c, sourceCommuns, tables));
  }
  for (const c of messe.communs_propres) res.set(c.section, c);
  return ORDRE.filter((s) => res.has(s)).map((s) => res.get(s)!);
}

function resoudreIdem(c: CaseTableau, table: TableauMensuel, tables: TableauMensuel[], profondeur = 0): CaseTableau {
  if (c.idem_mois == null) return c;
  const autre = tables.find((t) => t.mois === c.idem_mois && t !== table);
  if (!autre || profondeur > 3) return { ...c, note: `${c.note ?? 'idem'} : tableau de ce mois non fourni` };
  const source = autre.communs.find((x) => x.section === c.section);
  if (!source) return c;
  const r = resoudreIdem(source, autre, tables, profondeur + 1);
  return { ...r, note: `repris du mois de ${nomMoisCourt(c.idem_mois)}` };
}

const NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const nomMoisCourt = (m: number) => NOMS[m - 1] ?? String(m);

// ---------- rapprochement avec la bibliothèque ----------
export interface Candidat {
  id: number;
  titre: string;
  score: number;
}

const cle = (t: string) => cleTitre(t).replace(/ /g, '');
const bigrammes = (s: string) => {
  const r = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) r.set(s.slice(i, i + 2), (r.get(s.slice(i, i + 2)) ?? 0) + 1);
  return r;
};

/** Ressemblance de deux titres (0 à 1), insensible aux accents, à la casse, à la ponctuation et aux espaces. */
export function similitude(a: string, b: string): number {
  const x = cle(a);
  const y = cle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x))) return 0.9;
  const bx = bigrammes(x);
  const by = bigrammes(y);
  let commun = 0;
  for (const [k, n] of bx) commun += Math.min(n, by.get(k) ?? 0);
  return (2 * commun) / (Math.max(x.length - 1, 1) + Math.max(y.length - 1, 1));
}

export function candidats(titre: string, chants: { id: number; titre: string }[], max = 5): Candidat[] {
  return chants
    .map((c) => ({ id: c.id, titre: c.titre, score: similitude(titre, c.titre) }))
    .filter((c) => c.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, max);
}

export const SEUIL_AUTO = 0.85;

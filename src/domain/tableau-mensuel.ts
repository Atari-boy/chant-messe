/** Construction du tableau mensuel (le sens inverse de l'import) : données seulement, sans PDF. */
import { NOM_MOIS } from '../import/parse-tableau';

export interface SectionMesse {
  nom: string;
  chant_titre?: string | null;
  chant_diapos_titre?: string | null;
  texte_libre?: string | null;
  couplets?: string | null;
  afficher_diapos?: boolean;
}
export interface MesseEntree {
  titre: string;
  date_messe: string; // AAAA-MM-JJ
  sections: SectionMesse[];
}

export interface CelluleTableau {
  lignes: string[];
}
export interface LigneTableau {
  date: string; // « 3/1 »
  titre: string;
  /** Chants communs propres à cette messe (écart avec l'en-tête), affichés en rouge. */
  particularites: string[];
  cellules: CelluleTableau[]; // une par colonne
}
export interface TableauAGenerer {
  titre: string;
  annee: number;
  annee_liturgique: 'A' | 'B' | 'C';
  communs: { nom: string; titre: string | null }[];
  colonnes: string[];
  lignes: LigneTableau[];
}

const norm = (t: string) =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Colonnes du tableau, dans l'ordre, avec les noms de section de l'application qui s'y rangent. */
const COLONNES: { titre: string; cles: string[] }[] = [
  { titre: 'Ouverture', cles: ['ouverture'] },
  { titre: 'Psaume', cles: ['psaume'] },
  { titre: 'Prière universelle', cles: ['prieres universelles', 'priere universelle'] },
  { titre: 'Offertoire', cles: ['offertoire'] },
  { titre: 'Communion', cles: ['communion'] },
  { titre: 'Envoi', cles: ['envoi'] },
];
const COMMUNS: { nom: string; cles: string[] }[] = [
  { nom: 'Kyrie', cles: ['kyrie'] },
  { nom: 'Gloria', cles: ['gloria'] },
  { nom: 'Alléluia', cles: ['alleluia'] },
  { nom: 'Sanctus', cles: ['sanctus'] },
  { nom: 'Anamnèse', cles: ['anamnese'] },
  { nom: 'Agnus Dei', cles: ['agneau de dieu', 'agnus dei', 'agnus'] },
];

/** Cycle liturgique A/B/C : somme des chiffres de l'année liturgique (0 → C, 1 → A, 2 → B). */
export function anneeLiturgique(dateIso: string): 'A' | 'B' | 'C' {
  const [a = 0, m = 1, j = 1] = dateIso.split('-').map(Number);
  const noel = new Date(Date.UTC(a, 11, 25)).getUTCDay() || 7; // lundi=1 … dimanche=7
  const avent1 = 25 - noel - 21; // jour de décembre (peut être négatif → novembre)
  const debut = Date.UTC(a, 11, avent1);
  const annee = Date.UTC(a, m - 1, j) >= debut ? a + 1 : a;
  const somme = String(annee).split('').reduce((s, c) => s + Number(c), 0);
  return (['C', 'A', 'B'] as const)[somme % 3]!;
}

/** « FM, pas de dia » → « FM » ; « Alléluia (feuille de chant) » → « Alléluia ». */
export function titreAffiche(t: string): string {
  const s = t.replace(/\s*\(feuille de chant\)\s*$/i, '').trim();
  // « FM, pas de dia », « Communion (FM feuille de chant) »… : fond musical, on affiche son contenu : « FM »
  return /\bFM\b/i.test(s) && /(feuille de chant|pas de dia)/i.test(s) ? 'FM' : s;
}

function contenu(s: SectionMesse): string | null {
  const texte = s.texte_libre?.trim();
  if (texte) return texte;
  const t = s.chant_titre ?? s.chant_diapos_titre;
  return t ? titreAffiche(t) : null;
}

export function construireTableau(messes: MesseEntree[]): TableauAGenerer {
  if (!messes.length) throw new Error('Aucune messe');
  const tri = [...messes].sort((a, b) => a.date_messe.localeCompare(b.date_messe));
  const trouver = (m: MesseEntree, cles: string[]) => m.sections.find((s) => cles.includes(norm(s.nom)));

  const communs = COMMUNS.map((c) => {
    const valeurs = tri.map((m) => {
      const s = trouver(m, c.cles);
      return s ? (s.chant_titre ?? s.chant_diapos_titre ?? null) : null;
    });
    const compte = new Map<string, number>();
    for (const v of valeurs) if (v) compte.set(titreAffiche(v), (compte.get(titreAffiche(v)) ?? 0) + 1);
    const [titre] = [...compte.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null];
    return { def: c, valeurs, titre: titre as string | null };
  });

  const lignes: LigneTableau[] = tri.map((m, i) => {
    const [, mois = 1, jour = 1] = m.date_messe.split('-').map(Number);
    const particularites: string[] = [];
    for (const c of communs) {
      const v = c.valeurs[i];
      if (v && titreAffiche(v) !== c.titre) particularites.push(`${c.def.nom} : ${titreAffiche(v)}`);
    }
    const cellules = COLONNES.map((col) => {
      const s = trouver(m, col.cles);
      const lignesCellule: string[] = [];
      if (s) {
        const c = contenu(s);
        if (c) lignesCellule.push(c);
        if (c && !s.texte_libre?.trim() && s.couplets?.trim()) lignesCellule.push(s.couplets.trim());
      }
      return { lignes: lignesCellule };
    });
    return { date: `${jour}/${mois}`, titre: m.titre, particularites, cellules };
  });

  const premier = tri[0]!.date_messe.split('-').map(Number) as [number, number, number];
  const dernier = tri[tri.length - 1]!.date_messe.split('-').map(Number) as [number, number, number];
  const nomsMois = new Set(tri.map((m) => m.date_messe.slice(0, 7)));
  const mois = nomsMois.size === 1 ? NOM_MOIS[premier[1] - 1] : `${NOM_MOIS[premier[1] - 1]} - ${NOM_MOIS[dernier[1] - 1]}`;
  const annee = premier[0];
  const annee_liturgique = anneeLiturgique(tri[0]!.date_messe);
  return {
    titre: `Chants des week-ends de ${mois} ${annee}`,
    annee,
    annee_liturgique,
    communs: communs.map((c) => ({
      nom: c.def.nom,
      // un commun qui porte le seul nom de sa section (ex. « Alléluia ») n'apprend rien
      titre: c.titre && norm(c.titre) !== norm(c.def.nom) ? c.titre : null,
    })),
    colonnes: COLONNES.map((c) => c.titre),
    lignes,
  };
}

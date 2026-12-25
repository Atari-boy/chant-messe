/**
 * Lecture géométrique d'un tableau mensuel au format PDF (Word → imprimante PDF) :
 * les bordures sont de fins rectangles remplis ; on en déduit la grille et on y range les fragments de texte.
 * Résultat : une grille de cellules (lignes de texte) + le texte hors tableau (en-tête du mois).
 */
// @ts-ignore — les types du build « legacy » ne sont pas résolus par tous les réglages TypeScript
import { getDocument, OPS, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface GrilleTableau {
  /** lignes[r][c] = lignes de texte de la cellule (vide si rien). */
  lignes: string[][][];
  /** Texte situé hors du tableau, ligne par ligne (haut de page). */
  horsTableau: string[];
}

interface Fragment {
  str: string;
  x: number;
  y: number;
}

type Matrice = number[];
const identite: Matrice = [1, 0, 0, 1, 0, 0];

const appliquer = (m: Matrice, x: number, y: number): [number, number] => [m[0]! * x + m[2]! * y + m[4]!, m[1]! * x + m[3]! * y + m[5]!];

function grouper(valeurs: number[], tolerance: number): number[] {
  const tri = [...valeurs].sort((a, b) => a - b);
  const centres: number[] = [];
  let groupe: number[] = [];
  for (const v of tri) {
    if (groupe.length && v - groupe[groupe.length - 1]! > tolerance) {
      centres.push(groupe.reduce((a, b) => a + b, 0) / groupe.length);
      groupe = [];
    }
    groupe.push(v);
  }
  if (groupe.length) centres.push(groupe.reduce((a, b) => a + b, 0) / groupe.length);
  return centres;
}

const plusProche = (centres: number[], v: number) =>
  centres.reduce((meilleur, c, i) => (Math.abs(c - v) < Math.abs(centres[meilleur]! - v) ? i : meilleur), 0);

function lignesDeFragments(frags: Fragment[]): string[] {
  const tri = [...frags].sort((a, b) => a.y - b.y || a.x - b.x);
  const lignes: Fragment[][] = [];
  for (const f of tri) {
    const derniere = lignes[lignes.length - 1];
    if (derniere && Math.abs(derniere[0]!.y - f.y) <= 4.5) derniere.push(f);
    else lignes.push([f]);
  }
  return lignes
    .map((l) =>
      l
        .sort((a, b) => a.x - b.x)
        .map((f) => f.str)
        .join('')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((l) => l !== '');
}

export async function extraireGrille(contenu: Uint8Array): Promise<GrilleTableau> {
  const tache = getDocument({ data: new Uint8Array(contenu), useSystemFonts: true, verbosity: 0 });
  const doc = await tache.promise;
  try {
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const pointVue = (x: number, y: number): [number, number] => appliquer(vp.transform, x, y);

    // 1) Traits du tableau : les bordures sont de fins rectangles remplis
    const ops = await page.getOperatorList();
    const pile: Matrice[] = [];
    let ctm: Matrice = identite;
    const verticaux: { x: number; h: number }[] = [];
    const horizontaux: { y: number; w: number; x0: number; x1: number }[] = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i];
      const args = ops.argsArray[i];
      if (fn === OPS.save) pile.push(ctm);
      else if (fn === OPS.restore) ctm = pile.pop() ?? identite;
      else if (fn === OPS.transform) ctm = Util.transform(ctm, args);
      else if (fn === OPS.constructPath && args[0] === OPS.fill && args[2]) {
        const [x0, y0, x1, y1] = Array.from(args[2] as ArrayLike<number>);
        const a = pointVue(...appliquer(ctm, x0!, y0!));
        const b = pointVue(...appliquer(ctm, x1!, y1!));
        const [gx, dx, hy, by] = [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])];
        if (dx - gx < 1.5 && by - hy >= 8) verticaux.push({ x: (gx + dx) / 2, h: by - hy });
        else if (by - hy < 1.5 && dx - gx >= 8) horizontaux.push({ y: (hy + by) / 2, w: dx - gx, x0: gx, x1: dx });
      }
    }
    const colonnes = grouper(verticaux.map((v) => v.x), 2);
    if (colonnes.length < 3) throw new Error('Aucun tableau reconnu dans ce PDF.');
    const largeur = colonnes[colonnes.length - 1]! - colonnes[0]!;
    const rangs = grouper(horizontaux.map((h) => h.y), 1.5).filter((y) => {
      const somme = horizontaux.filter((h) => Math.abs(h.y - y) <= 1.5).reduce((t, h) => t + h.w, 0);
      return somme >= 0.7 * largeur;
    });
    if (rangs.length < 2) throw new Error('Aucun tableau reconnu dans ce PDF.');

    // 2) Texte rangé dans sa cellule
    const contenu_ = await page.getTextContent();
    const parCellule = new Map<string, Fragment[]>();
    const hors: Fragment[] = [];
    const indice = (bords: number[], v: number) => {
      if (v < bords[0]! - 1 || v > bords[bords.length - 1]! + 1) return -1;
      let k = 0;
      while (k < bords.length - 2 && v >= bords[k + 1]! - 0.5) k++;
      return k;
    };
    for (const it of contenu_.items as { str: string; transform: number[] }[]) {
      if (it.str === '') continue;
      const [x, y] = pointVue(it.transform[4]!, it.transform[5]!);
      const c = indice(colonnes, x);
      const r = indice(rangs, y - 1);
      const f = { str: it.str, x, y };
      if (c < 0 || r < 0) hors.push(f);
      else parCellule.set(`${r}:${c}`, [...(parCellule.get(`${r}:${c}`) ?? []), f]);
    }
    const lignes: string[][][] = Array.from({ length: rangs.length - 1 }, (_, r) =>
      Array.from({ length: colonnes.length - 1 }, (_, c) => lignesDeFragments(parCellule.get(`${r}:${c}`) ?? [])),
    );
    return { lignes, horsTableau: lignesDeFragments(hors) };
  } finally {
    await tache.destroy();
  }
}

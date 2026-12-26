/**
 * Repère les sections dont le brouillon a été retouché à la main : on compare le brouillon actuel
 * à l'instantané pris au moment de la génération (et non à une régénération, qui changerait
 * dès qu'on modifie un chant ou une section).
 */
import type { Bloc } from './feuille';
import type { Diapo } from './diapos';

export interface InstantaneDiapos {
  diapos: Diapo[];
  /** Id des sections ayant produit un groupe de diapositives, dans l'ordre. */
  groupes: (number | null)[];
}

const cleBloc = (b: Bloc) => JSON.stringify([b.style, b.etiquette ?? null, b.texte, b.separateur]);
const cleDiapo = (d: Diapo) => JSON.stringify([d.type, d.texte ?? null]);

/** Noms des sections dont les blocs (étiquette « Nom : … ») ne sont plus ceux de la génération. */
export function sectionsRetoucheesFeuille(noms: string[], genere: Bloc[], actuel: Bloc[]): Set<string> {
  const resultat = new Set<string>();
  const blocsDe = (blocs: Bloc[], nom: string) => blocs.filter((b) => b.etiquette?.startsWith(`${nom} :`)).map(cleBloc);
  for (const nom of new Set(noms)) {
    const a = blocsDe(genere, nom);
    const b = blocsDe(actuel, nom);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) resultat.add(nom);
  }
  return resultat;
}

const segments = (diapos: Diapo[]): string[][] => {
  const res: string[][] = [[]];
  for (const d of diapos) {
    if (d.type === 'vide') res.push([]);
    else if (d.type !== 'pdf') res[res.length - 1]!.push(cleDiapo(d));
  }
  return res;
};

/** Ids des sections dont les diapositives ne sont plus celles de la génération. */
export function sectionsRetoucheesDiapos(genere: InstantaneDiapos, actuel: Diapo[]): Set<number> {
  const resultat = new Set<number>();
  const ids = genere.groupes.filter((g): g is number => g != null);
  const a = segments(genere.diapos);
  const b = segments(actuel);
  if (a.length !== b.length) {
    ids.forEach((i) => resultat.add(i)); // diapositives vides ajoutées ou retirées : structure modifiée
    return resultat;
  }
  genere.groupes.forEach((id, k) => {
    // segment 0 = tête (image / préambule) ; le groupe k occupe le segment k + 1
    const x = a[k + 1] ?? [];
    const y = b[k + 1] ?? [];
    if (id != null && (x.length !== y.length || x.some((v, i) => v !== y[i]))) resultat.add(id);
  });
  return resultat;
}

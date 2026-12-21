/**
 * Lecture d'une feuille de chant existante (texte extrait d'un PDF fait à la main)
 * pour amorcer la bibliothèque. Format attendu :
 *
 *   Titre de la messe JJ/MM/AAAA (v2)
 *   <préambule, plusieurs lignes>
 *   Ouverture : couplet 1 :
 *   <texte>
 *   Ouverture : refrain :
 *   <texte, ou vide si le refrain revient>
 *   Psaume :
 *   <texte libre>
 *   Alléluia : pas de dia
 *
 * Les retours à la ligne ajoutés par la mise en page (ligne coupée sans ponctuation
 * suivie d'une minuscule) sont recollés ; le reste est conservé tel quel.
 */
import type { TypePartie } from '../domain/feuille';

export interface EntreeImport {
  cle: string; // 'refrain' | 'c1' | 'c2'...
  type: TypePartie;
  numero: number | null;
  texte: string;
}
export interface SectionImport {
  nom: string; // nom canonique (celui de la liste fournie)
  afficherDiapos: boolean;
  texteLibre: string | null;
  parties: EntreeImport[]; // parties distinctes, dans l'ordre de première apparition
  sequence: string[]; // clés, dans l'ordre du document
}
export interface FeuilleImport {
  titre: string;
  dateIso: string | null;
  preambule: string | null;
  sections: SectionImport[];
  avertissements: string[];
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function rejoindreLignes(lignes: string[]): string {
  const out: string[] = [];
  for (const l of lignes) {
    const prev = out[out.length - 1];
    if (prev !== undefined && !/[,.;:!?…»)\]]\s*$/.test(prev) && /^\p{Ll}/u.test(l.trim())) {
      out[out.length - 1] = `${prev.trimEnd()} ${l.trim()}`;
    } else {
      out.push(l.trim());
    }
  }
  return out.join('\n');
}

export function parserFeuille(texte: string, sectionsConnues: string[]): FeuilleImport {
  const canon = new Map(sectionsConnues.map((n) => [norm(n), n]));
  const lignes = texte
    .replace(/\f/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim() !== '');
  const avertissements: string[] = [];

  const ligneTitre = lignes.shift() ?? '';
  const mt = /^(.*?)\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(ligneTitre);
  const titre = (mt ? (mt[1] ?? "") : ligneTitre).trim();
  const dateIso = mt ? `${mt[4]}-${mt[3]}-${mt[2]}` : null;

  interface Courant {
    sec: SectionImport;
    lignesLibres: string[];
    entrees: { cle: string; type: TypePartie; numero: number | null; lignes: string[] }[];
  }
  const sections: Courant[] = [];
  const preLignes: string[] = [];
  let courant: Courant | null = null;

  const ouvrir = (nom: string): Courant => {
    if (!courant || courant.sec.nom !== nom) {
      courant = {
        sec: { nom, afficherDiapos: true, texteLibre: null, parties: [], sequence: [] },
        lignesLibres: [],
        entrees: [],
      };
      sections.push(courant);
    }
    return courant;
  };

  for (const l of lignes) {
    const m1 = /^(.+?)\s*[:–-]\s*(refrain|couplet\s*(\d+))\s*:?\s*$/i.exec(l.trim());
    const nom1 = m1 ? canon.get(norm(m1[1]!)) : undefined;
    if (m1 && nom1) {
      const c = ouvrir(nom1);
      const estRefrain = /^refrain$/i.test(m1[2]!);
      c.entrees.push(
        estRefrain
          ? { cle: 'refrain', type: 'refrain', numero: null, lignes: [] }
          : { cle: `c${Number(m1[3])}`, type: 'couplet', numero: Number(m1[3]), lignes: [] },
      );
      continue;
    }
    const m2 = /^(.+?)\s*:\s*(.*)$/.exec(l.trim());
    const nom2 = m2 ? canon.get(norm(m2[1]!)) : undefined;
    if (m2 && nom2) {
      const c = ouvrir(nom2);
      const reste = m2[2]!.trim();
      if (/^pas de dia/i.test(reste)) c.sec.afficherDiapos = false;
      else if (reste) c.lignesLibres.push(reste);
      continue;
    }
    // ligne de texte
    if (!courant) preLignes.push(l);
    else {
      const c = courant as Courant;
      const derniere = c.entrees[c.entrees.length - 1];
      if (derniere) derniere.lignes.push(l);
      else c.lignesLibres.push(l);
    }
  }

  const resultat: SectionImport[] = sections.map((c) => {
    const sec = c.sec;
    for (const e of c.entrees) {
      const t = rejoindreLignes(e.lignes);
      const deja = sec.parties.find((p) => p.cle === e.cle);
      if (!deja) {
        if (t) sec.parties.push({ cle: e.cle, type: e.type, numero: e.numero, texte: t });
        else {
          avertissements.push(`${sec.nom} : « ${e.cle} » sans texte, ignoré.`);
          continue;
        }
      } else if (t && t !== deja.texte) {
        avertissements.push(`${sec.nom} : « ${e.cle} » réapparaît avec un texte différent, premier texte conservé.`);
      }
      sec.sequence.push(e.cle);
    }
    const libre = rejoindreLignes(c.lignesLibres);
    sec.texteLibre = libre || null;
    return sec;
  });

  return {
    titre,
    dateIso,
    preambule: preLignes.length ? rejoindreLignes(preLignes) : null,
    sections: resultat,
    avertissements,
  };
}

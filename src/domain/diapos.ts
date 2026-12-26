/**
 * Construction du brouillon du diaporama (logique pure).
 *
 * Règles déduites du diaporama fait à la main :
 *  - 1re diapositive : image + préambule (ou préambule seul s'il n'y a pas d'image) ;
 *  - une diapositive vide AVANT chaque section affichée, et une vide à la fin ;
 *  - un chant : une diapositive par partie de la séquence, le refrain étant
 *    réaffiché à chaque retour (contrairement à la feuille de chant) ;
 *  - un texte libre (ou « texte pour les diapos » s'il existe) : une diapositive
 *    par paragraphe (blocs séparés par une ligne vide) ;
 *  - section « pas de dia » : aucune diapositive, pas de diapositive vide non plus ;
 *  - une diapositive de plus de maxLignes lignes est découpée.
 */
import type { MesseSource, SectionSource } from './feuille';

export interface SectionDiapoSource extends SectionSource {
  afficherDiapos: boolean;
  texteDiapos: string | null;
  /** Chant propre au diaporama (ex. Credo complet) ; null = même chant que la feuille. */
  chantDiapos?: SectionSource['chant'];
}

export interface MesseDiaposSource extends Omit<MesseSource, 'sections'> {
  aImage: boolean;
  sections: SectionDiapoSource[];
}

export interface Diapo {
  /** 'pdf' : un PDF envoyé par l'utilisateur, inséré tel quel (toutes ses pages) à cet endroit. */
  type: 'image' | 'vide' | 'texte' | 'pdf';
  texte: string | null;
  pdf_id?: number | null;
  /** Informations d'affichage, renseignées en lecture seulement. */
  pdf_nom?: string | null;
  pdf_nb_pages?: number | null;
}

export interface OptionsDiapos {
  maxLignes?: number;
}

const paragraphes = (t: string) =>
  t
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

function decouper(texte: string, maxLignes: number): string[] {
  const lignes = texte.split('\n');
  if (lignes.length <= maxLignes) return [texte];
  const nb = Math.ceil(lignes.length / maxLignes);
  const taille = Math.ceil(lignes.length / nb); // morceaux de taille équilibrée
  const morceaux: string[] = [];
  for (let i = 0; i < lignes.length; i += taille) morceaux.push(lignes.slice(i, i + taille).join('\n'));
  return morceaux;
}

export function construireDiapos(
  messe: MesseDiaposSource,
  options: OptionsDiapos = {},
): { diapos: Diapo[]; avertissements: string[]; groupes: (number | null)[] } {
  const maxLignes = options.maxLignes ?? 14;
  const diapos: Diapo[] = [];
  const avertissements: string[] = [];
  const groupes: (number | null)[] = [];

  const preambule = messe.preambule?.trim() || null;
  if (messe.aImage) diapos.push({ type: 'image', texte: preambule });
  else if (preambule) diapos.push({ type: 'texte', texte: preambule });

  let sectionsAffichees = 0;
  for (const section of messe.sections) {
    if (!section.afficherDiapos) continue;

    const textes: string[] = [];
    const chant = section.chantDiapos ?? section.chant;
    if (chant) {
      const parId = new Map(chant.parties.map((p) => [p.id, p]));
      for (const id of chant.sequence) {
        const p = parId.get(id);
        if (!p) {
          avertissements.push(`Section « ${section.nom} » : partie ${id} introuvable dans « ${chant.titre} ».`);
        } else {
          textes.push(p.texte.trim());
        }
      }
    } else {
      const libre = section.texteDiapos?.trim() || section.texteLibre?.trim();
      if (libre) textes.push(...paragraphes(libre));
    }

    const tranches = textes.flatMap((t) => {
      const morceaux = decouper(t, maxLignes);
      if (morceaux.length > 1) {
        avertissements.push(`Section « ${section.nom} » : un texte de ${t.split('\n').length} lignes est découpé en ${morceaux.length} diapositives.`);
      }
      return morceaux;
    });

    if (tranches.length === 0) {
      avertissements.push(`Section « ${section.nom} » : aucun contenu pour les diapositives, section ignorée.`);
      continue;
    }
    diapos.push({ type: 'vide', texte: null });
    groupes.push(section.id ?? null);
    for (const t of tranches) diapos.push({ type: 'texte', texte: t });
    sectionsAffichees += 1;
  }
  if (sectionsAffichees > 0) diapos.push({ type: 'vide', texte: null });

  return { diapos, avertissements, groupes };
}

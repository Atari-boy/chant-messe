/**
 * Construction du brouillon de la feuille de chant (logique pure, sans base de données).
 *
 * Règles, déduites de la feuille faite à la main :
 *  - un bloc titre (« Sainte Famille 27/12/2026 »), puis le préambule ;
 *  - pour chaque section : un bloc par partie de la séquence du chant,
 *    étiquette « Ouverture : couplet 1 : » ;
 *  - une partie déjà imprimée (refrain qui revient) n'est pas réimprimée :
 *    on ne met que l'étiquette (option repeterRefrain pour tout réimprimer) ;
 *  - une section en texte libre donne un bloc « Psaume : » + texte ;
 *  - une section vide est ignorée et signalée dans les avertissements.
 */
export type TypePartie = 'refrain' | 'couplet' | 'autre';

export interface PartieSource {
  id: number;
  type: TypePartie;
  numero: number | null;
  texte: string;
}

export interface SectionSource {
  id?: number;
  nom: string;
  texteLibre: string | null;
  chant: { titre: string; parties: PartieSource[]; sequence: number[] } | null;
  /** Étiquette = nom de la section seul (« Psaume : »), sans refrain ni couplet. */
  etiquetteSimple?: boolean;
}

export interface MesseSource {
  titre: string;
  dateMesse: string; // YYYY-MM-DD
  preambule: string | null;
  sections: SectionSource[];
}

export type Separateur = 'simple' | 'double';

export interface Bloc {
  style: 'titre' | 'bloc';
  etiquette: string | null;
  texte: string;
  /** Filet sous le bloc : simple entre les parties d'un même chant, double entre deux chants (sections). */
  separateur: Separateur;
}

export interface OptionsFeuille {
  repeterRefrain?: boolean;
}

export function formaterDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function libellePartie(p: Pick<PartieSource, 'type' | 'numero'>): string | null {
  if (p.type === 'refrain') return 'refrain';
  if (p.type === 'couplet') return `couplet ${p.numero ?? ''}`.trim();
  return null;
}

export function construireFeuille(
  messe: MesseSource,
  options: OptionsFeuille = {},
): { blocs: Bloc[]; avertissements: string[] } {
  const blocs: Bloc[] = [];
  const avertissements: string[] = [];

  blocs.push({
    style: 'titre',
    etiquette: null,
    texte: `${messe.titre} ${formaterDate(messe.dateMesse)}`.trim(),
    separateur: 'double',
  });
  if (messe.preambule?.trim()) {
    blocs.push({ style: 'bloc', etiquette: null, texte: messe.preambule.trim(), separateur: 'double' });
  }

  for (const section of messe.sections) {
    const debutSection = blocs.length;
    construireSection(section);
    // Le dernier bloc d'une section se termine par le filet double ; les autres par un filet simple
    if (blocs.length > debutSection) blocs[blocs.length - 1]!.separateur = 'double';
  }
  return { blocs, avertissements };

  function construireSection(section: SectionSource) {
    if (section.chant) {
      const { parties, sequence, titre } = section.chant;
      if (sequence.length === 0) {
        avertissements.push(`Section « ${section.nom} » : le chant « ${titre} » n'a pas d'ordre de chant.`);
        return;
      }
      const parId = new Map(parties.map((p) => [p.id, p]));
      const dejaImprimees = new Set<number>();
      if (section.etiquetteSimple) {
        // Un seul bloc « Psaume : », qui contient le texte des parties dans l'ordre de chant
        const textes: string[] = [];
        for (const partieId of sequence) {
          const partie = parId.get(partieId);
          if (!partie) {
            avertissements.push(`Section « ${section.nom} » : partie ${partieId} introuvable dans « ${titre} ».`);
            continue;
          }
          const repetee = dejaImprimees.has(partie.id);
          dejaImprimees.add(partie.id);
          if (!repetee || options.repeterRefrain) textes.push(partie.texte.trim());
        }
        blocs.push({ style: 'bloc', etiquette: `${section.nom} :`, texte: textes.join('\n\n'), separateur: 'double' });
        return;
      }
      for (const partieId of sequence) {
        const partie = parId.get(partieId);
        if (!partie) {
          avertissements.push(`Section « ${section.nom} » : partie ${partieId} introuvable dans « ${titre} ».`);
          continue;
        }
        const libelle = libellePartie(partie);
        const etiquette = libelle ? `${section.nom} : ${libelle} :` : `${section.nom} :`;
        const repetee = dejaImprimees.has(partie.id);
        dejaImprimees.add(partie.id);
        blocs.push({
          style: 'bloc',
          etiquette,
          texte: repetee && !options.repeterRefrain ? '' : partie.texte.trim(),
          separateur: 'simple',
        });
      }
    } else if (section.texteLibre?.trim()) {
      blocs.push({ style: 'bloc', etiquette: `${section.nom} :`, texte: section.texteLibre.trim(), separateur: 'double' });
    } else {
      avertissements.push(`Section « ${section.nom} » : aucun chant ni texte, section ignorée.`);
    }
  }
}

import { PartieChant } from '../models';

export interface ChantCollage {
  parties: PartieChant[];
  sequence: string[];
  avertissements: string[];
}

/**
 * Analyse un chant collé en bloc : des étiquettes (« Refrain : », « Couplet 2 : », éventuellement
 * précédées du nom de la section, « Ouverture : couplet 1 : ») séparent les parties.
 * Une étiquette répétée sans texte (refrain qui revient) ajoute simplement une étape à l'ordre de chant.
 * L'ordre de chant est celui du texte collé.
 */
export function analyserChantCollage(texte: string): ChantCollage {
  const etiquette = /^\s*(?:[^:\n]+:\s*)?(refrain|couplet(?:\s*(\d+))?|strophe(?:\s*(\d+))?)\s*:?\s*$/i;
  const avertissements: string[] = [];
  const parties: PartieChant[] = [];
  const sequence: string[] = [];
  const lignesAvant: string[] = [];

  interface Courante {
    cle: string;
    lignes: string[];
  }
  let courante: Courante | null = null;
  let dernierCouplet = 0;
  const fermer = () => {
    if (!courante) return;
    const t = courante.lignes.join('\n').trim();
    const existante = parties.find((p) => p.cle === courante!.cle);
    if (!existante) {
      if (t) {
        const estRefrain = courante.cle === 'refrain';
        parties.push({
          cle: courante.cle,
          type: estRefrain ? 'refrain' : 'couplet',
          numero: estRefrain ? null : Number(courante.cle.slice(1)),
          texte: t,
        });
      } else {
        avertissements.push(`« ${libelle(courante.cle)} » n'a pas de texte : ignoré.`);
        sequence.pop();
      }
    } else if (t && t !== existante.texte) {
      avertissements.push(`« ${libelle(courante.cle)} » revient avec un texte différent : le premier texte est conservé.`);
    }
    courante = null;
  };

  for (const ligne of texte.replace(/\r\n?/g, '\n').split('\n')) {
    const m = etiquette.exec(ligne);
    if (m) {
      fermer();
      const mot = m[1]!.toLowerCase();
      let cle: string;
      if (mot.startsWith('refrain')) cle = 'refrain';
      else {
        const n = Number(m[2] ?? m[3] ?? dernierCouplet + 1);
        dernierCouplet = Math.max(dernierCouplet, n);
        cle = `c${n}`;
      }
      sequence.push(cle);
      courante = { cle, lignes: [] };
    } else if (courante) {
      courante.lignes.push(ligne);
    } else {
      lignesAvant.push(ligne);
    }
  }
  fermer();

  const avant = lignesAvant.join('\n').trim();
  if (avant) {
    if (parties.length === 0) {
      // aucune étiquette : tout le texte forme le couplet 1
      parties.push({ cle: 'c1', type: 'couplet', numero: 1, texte: avant });
      sequence.push('c1');
    } else {
      avertissements.push('Du texte placé avant la première étiquette a été ignoré.');
    }
  }
  return { parties, sequence, avertissements };
}

export function libelle(cle: string): string {
  if (cle === 'refrain') return 'Refrain';
  if (/^c\d+$/.test(cle)) return `Couplet ${cle.slice(1)}`;
  return 'Partie';
}

/** Ordre habituel : [refrain,] couplet 1, refrain, couplet 2, refrain… (se termine par le refrain). */
export function ordreHabituel(parties: PartieChant[], commencerParRefrain: boolean): string[] {
  const refrain = parties.find((p) => p.type === 'refrain')?.cle;
  const couplets = parties
    .filter((p) => p.type === 'couplet')
    .sort((a, b) => (a.numero ?? 0) - (b.numero ?? 0))
    .map((p) => p.cle);
  const autres = parties.filter((p) => p.type === 'autre').map((p) => p.cle);
  const ordre: string[] = [];
  if (refrain && commencerParRefrain) ordre.push(refrain);
  for (const c of couplets) {
    ordre.push(c);
    if (refrain) ordre.push(refrain);
  }
  return [...ordre, ...autres];
}

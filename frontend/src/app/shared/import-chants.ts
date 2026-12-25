import { PartieChant, SectionModele } from '../models';
import { analyserChantCollage } from './chant-collage';

export interface ChantImporte {
  /** Chemin d'origine (dossier/fichier) pour l'affichage. */
  sources: string[];
  titre: string;
  parties: PartieChant[];
  sequence: string[];
  /** Noms de sections habituelles déduits du dossier (un chant peut être rangé dans plusieurs dossiers). */
  sections: string[];
  avertissements: string[];
}

const sansAccent = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Clé de comparaison de titres : sans accents, majuscules, ponctuation ni espaces multiples. */
export const cleTitre = (t: string) =>
  sansAccent(t)
    .replace(/[œ]/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const CATEGORIES: [RegExp, string][] = [
  [/ouverture/, 'Ouverture'],
  [/kyrie/, 'Kyrie'],
  [/gloria/, 'Gloria'],
  [/psaume/, 'Psaume'],
  [/alleluia|acclamation/, 'Alléluia'],
  [/credo/, 'Credo'],
  [/prieres? universelles?/, 'Prières universelles'],
  [/offertoire/, 'Offertoire'],
  [/sanctus/, 'Sanctus'],
  [/anamnese/, 'Anamnèse'],
  [/notre pere/, 'Notre Père'],
  [/agneau/, 'Agneau de Dieu'],
  [/communion/, 'Communion'],
  [/envoi/, 'Envoi'],
];

/** Section de la messe correspondant à un nom de dossier (« 7-offertoire », « 5b- Acclamation… »), ou null. */
export function sectionDuDossier(dossier: string): string | null {
  const d = sansAccent(dossier).replace(/_/g, ' ');
  return CATEGORIES.find(([re]) => re.test(d))?.[1] ?? null;
}

/**
 * Le titre est le nom du fichier privé de son préfixe « 7-offertoire- ». Dans les noms, `_` remplace les
 * caractères spéciaux : on rétablit ce qui est sûr (apostrophes après l', d'…, virgules) et on signale le reste.
 */
export function titreDepuisNomFichier(nomFichier: string, dossier: string | null): { titre: string; douteux: boolean } {
  let base = nomFichier.replace(/\.docx$/i, '').trim();
  const pref = dossier ? new RegExp('^' + dossier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*-\\s*', 'i') : null;
  if (pref && pref.test(base)) base = base.replace(pref, '');
  else base = base.replace(/^\d+[a-z]?\s*-\s*[^-]*?-\s*/i, '');
  base = base
    .replace(/\s*\(\d+\)\s*$/, '') // « (1) », « (2) » : copies
    .replace(/\s*-\s*k\d+\s*$/i, '') // codes de recueil
    .replace(/__/g, ', ')
    .replace(/(aujourd)_(hui)/gi, "$1'$2")
    .replace(/\b([ldjnsctmLDJNSCTM]|[Qq]u)_(?=[aeiouyhàâéèêîïôûœAEIOUYH])/gu, "$1'");
  let douteux = false;
  if (/_\s*$/.test(base)) {
    base = base.replace(/_+\s*$/, '');
    douteux = true;
  }
  if (base.includes('_')) {
    douteux = true;
    base = base.replace(/_/g, '?');
  }
  return { titre: base.replace(/\s+/g, ' ').trim(), douteux };
}

const NOMS_SECTIONS = CATEGORIES.map(([, nom]) => sansAccent(nom));

/** Retire le bruit des documents Word : balise de catégorie, nom de section seul, tabulations, espaces insécables. */
export function nettoyerLignes(lignes: string[]): string[] {
  const propres = lignes.map((l) =>
    l
      .replace(/[\u00a0\u202f]/g, ' ')
      .replace(/\t+/g, ' ')
      .replace(/\s+,/g, ',')
      .trim(),
  );
  // 1re ligne : « 1-ouverture: »
  const debut = propres.findIndex((l) => l !== '');
  if (debut >= 0 && /^\d+[a-z]?\s*-.*:$/i.test(propres[debut]!)) propres[debut] = '';
  const sansNom = propres.map((l) => {
    const m = /^([^:]{1,30}?)\s*:$/.exec(l);
    return m && NOMS_SECTIONS.includes(sansAccent(m[1]!).trim()) ? '' : l;
  });
  // lignes vides multiples → une seule ; pas de ligne vide en tête ni en queue
  const res: string[] = [];
  for (const l of sansNom) if (l !== '' || (res.length && res[res.length - 1] !== '')) res.push(l);
  while (res.length && res[res.length - 1] === '') res.pop();
  return res;
}

export function analyserFichierChant(chemin: string, lignes: string[]): ChantImporte {
  const morceaux = chemin.split('/').filter(Boolean);
  const nomFichier = morceaux[morceaux.length - 1] ?? chemin;
  const dossier = morceaux.length > 1 ? morceaux[morceaux.length - 2]! : null;
  const section = dossier ? sectionDuDossier(dossier) : sectionDuDossier(nomFichier.split('-').slice(0, 2).join('-'));
  const { titre, douteux } = titreDepuisNomFichier(nomFichier, dossier);
  const avertissements: string[] = [];
  if (douteux) avertissements.push('Titre à vérifier : des caractères spéciaux ont été perdus dans le nom du fichier.');
  if (!section) avertissements.push('Dossier sans section correspondante : aucune section habituelle ne sera attribuée.');
  const texte = nettoyerLignes(lignes).join('\n');
  const a = analyserChantCollage(texte);
  avertissements.push(...a.avertissements);
  if (a.parties.some((p) => /^contrechant\s*:/im.test(p.texte))) {
    avertissements.push('Contient un « Contrechant : » laissé dans le texte du chant.');
  }
  let { parties, sequence } = a;
  if (parties.length === 0 && /pas de dia/i.test(nomFichier)) {
    // « FM, pas de dia » : fond musical, sans paroles
    parties = [{ cle: 'c1', type: 'couplet', numero: 1, texte: 'FM' }];
    sequence = ['c1'];
  } else if (parties.length === 0) avertissements.push('Aucun texte trouvé dans ce document.');
  return { sources: [chemin], titre, parties, sequence, sections: section ? [section] : [], avertissements };
}

/** Un même chant rangé dans plusieurs dossiers n'est créé qu'une fois, avec toutes ses sections habituelles. */
export function fusionnerDoublons(chants: ChantImporte[]): ChantImporte[] {
  const par = new Map<string, ChantImporte>();
  for (const c of chants) {
    const k = cleTitre(c.titre);
    const existant = par.get(k);
    if (!existant) {
      par.set(k, { ...c, sources: [...c.sources], sections: [...c.sections], avertissements: [...c.avertissements] });
      continue;
    }
    existant.sources.push(...c.sources);
    for (const s of c.sections) if (!existant.sections.includes(s)) existant.sections.push(s);
    const texte = (x: ChantImporte) => x.parties.map((p) => p.texte).join('\n');
    if (texte(existant) !== texte(c) && existant.parties.length && c.parties.length) {
      existant.avertissements.push(`Une autre version du texte existe (${c.sources[0]}) : la première est conservée.`);
    } else if (existant.parties.length === 0 && c.parties.length) {
      existant.parties = c.parties;
      existant.sequence = c.sequence;
    }
  }
  return [...par.values()];
}

/** Ids des sections habituelles à partir des noms déduits des dossiers. */
export function idsSections(noms: string[], modeles: SectionModele[]): number[] {
  const ids = noms.map((n) => modeles.find((m) => m.nom === n)?.id).filter((i): i is number => i != null);
  return ids;
}

export interface LigneJournal {
  titre: string;
  chant: ChantImporte;
  etat: 'a-faire' | 'ok' | 'erreur';
  retenu: boolean;
  existe: boolean;
  message: string;
}

/** Journal texte de l'import : un bloc par chant à vérifier, puis les fichiers ignorés. */
export function construireJournal(lignes: LigneJournal[], ignores: string[], quand: Date): string {
  const statut = (l: LigneJournal) =>
    l.etat === 'ok' ? 'importé' : l.etat === 'erreur' ? `ERREUR : ${l.message}` : l.existe ? 'non importé (déjà en bibliothèque)' : l.retenu ? 'prêt, pas encore importé' : 'non importé (décoché)';
  const aVerifier = lignes.filter((l) => l.chant.avertissements.length || l.etat === 'erreur' || l.existe);
  const out = [
    `Journal d'import des chants — ${quand.toLocaleString('fr-BE')}`,
    `${lignes.length} chant(s) détecté(s), ${lignes.filter((l) => l.etat === 'ok').length} importé(s), ${aVerifier.length} à vérifier, ${ignores.length} fichier(s) ignoré(s).`,
    '',
    '== Chants à vérifier ==',
  ];
  if (!aVerifier.length) out.push('(aucun)');
  for (const l of aVerifier) {
    const renomme = l.titre.trim() !== l.chant.titre ? ` (titre détecté : « ${l.chant.titre} »)` : '';
    out.push(`${l.titre}${renomme} [${statut(l)}]`);
    if (l.chant.sections.length) out.push(`  Sections : ${l.chant.sections.join(', ')}`);
    if (l.existe && l.etat !== 'ok') out.push('  Un chant de même titre existe déjà dans la bibliothèque.');
    for (const a of l.chant.avertissements) out.push(`  - ${a}`);
    out.push(`  Source : ${l.chant.sources.join(' ; ')}`);
    out.push('');
  }
  out.push('== Fichiers ignorés ==');
  if (!ignores.length) out.push('(aucun)');
  for (const i of ignores) out.push(`- ${i}`);
  return out.join('\n') + '\n';
}

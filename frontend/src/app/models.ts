export interface MesseResume {
  id: number;
  titre: string;
  date_messe: string; // AAAA-MM-JJ
  brouillons_le: string | null;
  modifie_le: string;
}

export interface Section {
  id: number;
  position: number;
  nom: string;
  section_modele_id: number | null;
  chant_id: number | null;
  chant_titre: string | null;
  chant_url_ecoute: string | null;
  chant_url_partition: string | null;
  chant_diapos_id: number | null;
  chant_diapos_titre: string | null;
  texte_libre: string | null;
  texte_diapos: string | null;
  afficher_diapos: boolean;
  couplets?: string | null;
  /** Choix final : true = texte libre, false = chant, null = selon ce qui est rempli. */
  utiliser_texte?: boolean | null;
  retouche_feuille?: boolean;
  retouche_diapos?: boolean;
}

export interface Messe extends MesseResume {
  preambule: string | null;
  a_une_image: boolean;
  a_brouillon_feuille: boolean;
  a_brouillon_diapos: boolean;
  cree_le: string;
  sections: Section[];
}

export interface SectionModele {
  id: number;
  ordre: number;
  nom: string;
  etiquette_simple?: boolean;
  afficher_diapos_defaut?: boolean;
}

export interface ChantResume {
  id: number;
  titre: string;
  auteur: string | null;
  url_ecoute?: string | null;
  url_partition?: string | null;
  sections_habituelles: number[];
  importe?: boolean;
  a_verifier?: boolean;
}

export type TypeDocument = 'feuille' | 'diapos';

export interface ResultatGeneration {
  avertissements: string[];
}

/** Modification d'une section (champs facultatifs). */
export interface SectionModif {
  nom?: string;
  chant_id?: number | null;
  chant_diapos_id?: number | null;
  texte_libre?: string | null;
  texte_diapos?: string | null;
  afficher_diapos?: boolean;
  utiliser_texte?: boolean | null;
}

// ---------- Chants (bibliothèque) ----------
export type TypePartie = 'refrain' | 'couplet' | 'autre';

export interface PartieChant {
  cle: string; // 'refrain' | 'c1' | 'c2'... référence utilisée par la séquence
  type: TypePartie;
  numero: number | null;
  texte: string;
}

export interface Chant {
  id?: number;
  titre: string;
  auteur: string | null;
  notes: string | null;
  url_ecoute: string | null;
  url_partition: string | null;
  parties: PartieChant[];
  sequence: string[]; // clés des parties, dans l'ordre de chant
  sections_habituelles: number[];
  importe?: boolean;
  a_verifier?: boolean;
}

export interface UtilisationChant {
  messe_id: number;
  titre: string;
  date_messe: string;
  section: string;
}

/** Bloc du brouillon de la feuille de chant. */
export interface BlocFeuille {
  style: 'titre' | 'bloc';
  etiquette: string | null;
  texte: string;
  /** Filet sous le bloc : simple dans un même chant, double entre deux chants. */
  separateur: 'simple' | 'double';
}

/** Diapositive du brouillon du diaporama. */
export interface DiapoBrouillon {
  type: 'image' | 'vide' | 'texte' | 'pdf';
  texte: string | null;
  /** Type « pdf » : PDF envoyé, dont toutes les pages sont insérées à cet endroit. */
  pdf_id?: number | null;
  pdf_nom?: string | null;
  pdf_nb_pages?: number | null;
}

/** Canevas de messe : liste de sections servant de point de départ à une nouvelle messe. */
export interface Canevas {
  id: number;
  nom: string;
  par_defaut: boolean;
  nb_sections: number;
  sections: { nom: string; afficher_diapos: boolean }[];
}

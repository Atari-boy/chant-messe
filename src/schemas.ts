import { z } from 'zod';

export const IdParam = z.object({ id: z.coerce.number().int().positive() });
export const IdSectionParam = z.object({
  id: z.coerce.number().int().positive(),
  sid: z.coerce.number().int().positive(),
});

/** Normalise les fins de ligne et supprime les espaces en fin de ligne. */
export const normaliserTexte = (t: string) =>
  t
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .trim();

const texte = z.string().transform(normaliserTexte);

// ---------- Chants ----------
const PartieInput = z.object({
  cle: z.string().min(1).max(40), // référence locale, utilisée dans « sequence »
  type: z.enum(['refrain', 'couplet', 'autre']),
  numero: z.number().int().positive().nullish(),
  texte: texte.pipe(z.string().min(1, 'Texte vide')),
});

/** Lien http(s) facultatif ; une chaîne vide équivaut à « pas de lien ». */
const lien = z
  .string()
  .trim()
  .nullish()
  .transform((v) => v || null)
  .refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), 'Le lien doit commencer par http:// ou https://');

export const Suppression = z.object({
  ids: z.array(z.number().int().positive()).max(5000).optional(),
  tous: z.boolean().optional(),
  force: z.boolean().optional(),
});

export const ChantInput = z
  .object({
    titre: z.string().trim().min(1),
    auteur: z.string().trim().nullish(),
    notes: z.string().trim().nullish(),
    url_ecoute: lien,
    url_partition: lien,
    parties: z.array(PartieInput).min(1),
    sequence: z.array(z.string()).min(1),
    sections_habituelles: z.array(z.number().int().positive()).default([]),
    importe: z.boolean().optional(), // création seulement (import en lot)
    a_verifier: z.boolean().optional(), // création seulement
  })
  .superRefine((c, ctx) => {
    const cles = new Set<string>();
    for (const [i, p] of c.parties.entries()) {
      if (cles.has(p.cle)) {
        ctx.addIssue({ code: 'custom', path: ['parties', i, 'cle'], message: `Clé en double : ${p.cle}` });
      }
      cles.add(p.cle);
      if (p.type === 'couplet' && p.numero == null) {
        ctx.addIssue({ code: 'custom', path: ['parties', i, 'numero'], message: 'Un couplet a besoin d\'un numéro' });
      }
    }
    if (c.parties.filter((p) => p.type === 'refrain').length > 1) {
      ctx.addIssue({ code: 'custom', path: ['parties'], message: 'Un seul refrain par chant' });
    }
    for (const [i, k] of c.sequence.entries()) {
      if (!cles.has(k)) {
        ctx.addIssue({ code: 'custom', path: ['sequence', i], message: `Partie inconnue : ${k}` });
      }
    }
  });
type ChantValide = z.infer<typeof ChantInput>;
export type ChantInputT = Omit<ChantValide, 'url_ecoute' | 'url_partition'> & {
  url_ecoute?: string | null;
  url_partition?: string | null;
};

// ---------- Messes ----------
export const MesseInput = z.object({
  titre: z.string().trim().min(1),
  date_messe: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu : AAAA-MM-JJ'),
  preambule: texte.nullish(),
});
export const MesseCreation = MesseInput.extend({
  avec_sections_modele: z.boolean().default(true),
  canevas_id: z.number().int().positive().nullish(), // absent : canevas par défaut (« Messe ordinaire »)
});

export const MesseDuplication = z.object({
  titre: z.string().trim().min(1),
  date_messe: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu : AAAA-MM-JJ'),
});

const coupletsChamp = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d+(\s*[-–—,;]\s*\d+)*$/.test(v), 'Format attendu : 1-2, 3-5 ou 1,3')
  .transform((v) => v || null);

export const MessesLot = z.object({
  canevas_id: z.number().int().positive().nullish(),
  messes: z
    .array(
      z.object({
        titre: z.string().trim().min(1),
        date_messe: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu : AAAA-MM-JJ'),
        sections: z.array(
          z.object({
            nom: z.string().trim().min(1),
            chant_id: z.number().int().positive().nullish(),
            texte_libre: texte.nullish(),
            couplets: coupletsChamp.nullish(),
            afficher_diapos: z.boolean().optional(),
          }),
        ),
      }),
    )
    .min(1)
    .max(40),
});

// ---------- Canevas ----------
export const CanevasCreation = z.object({
  nom: z.string().trim().min(1, 'Le nom du canevas est obligatoire').max(80),
  messe_id: z.number().int().positive(),
  remplacer: z.boolean().default(false),
});
export const CanevasRenommage = z.object({ nom: z.string().trim().min(1).max(80) });

export const SectionCreation = z.object({
  nom: z.string().trim().min(1),
  section_modele_id: z.number().int().positive().nullish(),
  chant_id: z.number().int().positive().nullish(),
  chant_diapos_id: z.number().int().positive().nullish(),
  texte_libre: texte.nullish(),
  texte_diapos: texte.nullish(),
  afficher_diapos: z.boolean().optional(), // absent : valeur par défaut du modèle de section
  couplets: coupletsChamp.nullish(),
  position: z.number().int().positive().optional(),
});
export const SectionModif = z
  .object({
    nom: z.string().trim().min(1),
    chant_id: z.number().int().positive().nullable(),
    chant_diapos_id: z.number().int().positive().nullable(),
    texte_libre: texte.nullable(),
    texte_diapos: texte.nullable(),
    afficher_diapos: z.boolean(),
    couplets: coupletsChamp.nullable(),
    utiliser_texte: z.boolean().nullable(),
  })
  .partial();
export const OrdreSections = z.object({ ids: z.array(z.number().int().positive()).min(1) });

// ---------- Brouillon de la feuille ----------
export const BlocInput = z.object({
  style: z.enum(['titre', 'bloc']).default('bloc'),
  etiquette: z.string().trim().nullish(),
  texte: z.string().transform((t) => t.replace(/\r\n?/g, '\n').trim()),
  separateur: z.enum(['simple', 'double']).default('double'),
});
export const BrouillonInput = z.object({ blocs: z.array(BlocInput).min(1) });
export const GenerationOptions = z
  .object({ repeter_refrain: z.boolean().optional() })
  .default({});

// ---------- Brouillon du diaporama ----------
export const DiapoInput = z
  .object({
    type: z.enum(['image', 'vide', 'texte', 'pdf']),
    texte: z.string().transform((t) => t.replace(/\r\n?/g, '\n').trim()).nullish(),
    pdf_id: z.number().int().positive().nullish(),
  })
  .superRefine((d, ctx) => {
    if (d.type === 'pdf' && !d.pdf_id) {
      ctx.addIssue({ code: 'custom', path: ['pdf_id'], message: 'Une diapositive PDF doit désigner un PDF envoyé' });
    }
    if (d.type === 'texte' && !d.texte) {
      ctx.addIssue({ code: 'custom', path: ['texte'], message: 'Une diapositive de texte ne peut pas être vide' });
    }
  });
export const BrouillonDiaposInput = z.object({ diapos: z.array(DiapoInput).min(1) });
export const GenerationDiaposOptions = z
  .object({ max_lignes: z.number().int().min(3).max(30).optional() })
  .default({});

/**
 * Amorce la bibliothèque à partir d'une feuille de chant PDF faite à la main.
 *   npm run import:feuille -- chemin/feuille.pdf
 * Crée un chant par section (à renommer ensuite) et une messe correspondante.
 * Nécessite l'outil « pdftotext » (poppler-utils) sur la machine.
 */
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { pool } from '../src/db';
import { parserFeuille } from '../src/import/parse-feuille';
import { creerChant } from '../src/services/chants';
import { creerMesse } from '../src/services/messes';

const fichier = process.argv[2];
if (!fichier) {
  console.error('Usage : npm run import:feuille -- fichier.pdf');
  process.exit(1);
}

const texte = execFileSync('pdftotext', ['-raw', '-enc', 'UTF-8', fichier, '-'], { encoding: 'utf8' });
const modele = (await pool.query('SELECT id, nom FROM section_modele ORDER BY ordre')).rows as { id: number; nom: string }[];
const feuille = parserFeuille(texte, modele.map((m) => m.nom));
const modeleId = new Map(modele.map((m) => [m.nom, m.id]));

const messe = await creerMesse({
  titre: feuille.titre || basename(fichier, '.pdf'),
  date_messe: feuille.dateIso ?? new Date().toISOString().slice(0, 10),
  preambule: feuille.preambule,
  avec_sections_modele: false,
});

let position = 1;
for (const s of feuille.sections) {
  let chantId: number | null = null;
  if (s.parties.length) {
    const chant = await creerChant({
      titre: `${s.nom} – ${feuille.titre} (importé)`,
      auteur: null,
      notes: `Importé de ${basename(fichier)} ; à renommer.`,
      parties: s.parties.map((p) => ({ cle: p.cle, type: p.type, numero: p.numero, texte: p.texte })),
      sequence: s.sequence,
      sections_habituelles: modeleId.has(s.nom) ? [modeleId.get(s.nom)!] : [],
    });
    chantId = chant!.id;
  }
  await pool.query(
    `INSERT INTO messe_section (messe_id, position, nom, section_modele_id, chant_id, texte_libre, afficher_diapos)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [messe!.id, position++, s.nom, modeleId.get(s.nom) ?? null, chantId, chantId ? null : s.texteLibre, s.afficherDiapos],
  );
}

console.log(`Messe créée : id ${messe!.id} (${feuille.sections.length} sections).`);
for (const a of feuille.avertissements) console.warn('Avertissement :', a);
await pool.end();

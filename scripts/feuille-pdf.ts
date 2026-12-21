/**
 * Génère le brouillon puis le PDF d'une messe, sans passer par l'API :
 *   npm run feuille:pdf -- <idMesse> [sortie.pdf]
 */
import { writeFileSync } from 'node:fs';
import { pool } from '../src/db';
import { formaterDate } from '../src/domain/feuille';
import { genererBrouillonFeuille, lireBrouillonFeuille } from '../src/services/brouillon';
import { genererFeuillePdf } from '../src/pdf/feuille';

const id = Number(process.argv[2]);
const sortie = process.argv[3] ?? `feuille-${id}.pdf`;
if (!id) {
  console.error('Usage : npm run feuille:pdf -- <idMesse> [sortie.pdf]');
  process.exit(1);
}
const { avertissements } = await genererBrouillonFeuille(id, true);
const m = (await pool.query('SELECT titre, date_messe FROM messe WHERE id = $1', [id])).rows[0];
const pdf = await genererFeuillePdf(`${m.titre} ${formaterDate(m.date_messe)}`, await lireBrouillonFeuille(id));
writeFileSync(sortie, pdf);
console.log(`PDF écrit : ${sortie}`);
for (const a of avertissements) console.warn('Avertissement :', a);
await pool.end();

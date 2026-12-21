/**
 * Génère le brouillon puis le PDF du diaporama d'une messe, sans passer par l'API :
 *   npm run diapos:pdf -- <idMesse> [sortie.pdf]
 */
import { writeFileSync } from 'node:fs';
import { pool } from '../src/db';
import { formaterDate } from '../src/domain/feuille';
import { genererBrouillonDiapos, lireBrouillonDiapos } from '../src/services/brouillon';
import { genererDiaposPdf } from '../src/pdf/diapos';

const id = Number(process.argv[2]);
const sortie = process.argv[3] ?? `diapos-${id}.pdf`;
if (!id) {
  console.error('Usage : npm run diapos:pdf -- <idMesse> [sortie.pdf]');
  process.exit(1);
}
const { avertissements } = await genererBrouillonDiapos(id, true);
const m = (await pool.query('SELECT titre, date_messe, image_data FROM messe WHERE id = $1', [id])).rows[0];
const pdf = await genererDiaposPdf(`${m.titre} ${formaterDate(m.date_messe)}`, await lireBrouillonDiapos(id), m.image_data ?? null);
writeFileSync(sortie, pdf);
console.log(`PDF écrit : ${sortie}`);
for (const a of avertissements) console.warn('Avertissement :', a);
await pool.end();

// Crée les tables si elles n'existent pas encore, puis applique les mises à jour : npm run db:init
// Les mises à jour ne sont rejouées que si db/migrations.sql a changé (empreinte mémorisée en base) :
// au démarrage ordinaire, aucun verrou n'est pris sur les tables.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pool } from '../src/db';

const lire = (nom: string) => readFileSync(new URL(`../db/${nom}`, import.meta.url), 'utf8');
const delaiVerrou = process.env.MIGRATION_LOCK_TIMEOUT ?? '30s';

console.log('Initialisation de la base…');
const client = await pool.connect();
try {
  await client.query(`SET lock_timeout = '${delaiVerrou.replace(/[^0-9a-z]/gi, '')}'`);
  const existe = await client.query("SELECT to_regclass('public.chant') AS t");
  if (!existe.rows[0].t) {
    await client.query(lire('schema.sql'));
    console.log('Schéma créé.');
  } else {
    const migrations = lire('migrations.sql');
    const empreinte = createHash('sha256').update(migrations).digest('hex');
    await client.query('CREATE TABLE IF NOT EXISTS app_meta (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL)');
    const deja = await client.query("SELECT valeur FROM app_meta WHERE cle = 'migrations'");
    if (deja.rows[0]?.valeur === empreinte) {
      console.log('Schéma à jour : rien à appliquer.');
    } else {
      await client.query(migrations);
      await client.query(
        "INSERT INTO app_meta (cle, valeur) VALUES ('migrations', $1) ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur",
        [empreinte],
      );
      console.log('Schéma déjà créé ; mises à jour appliquées.');
    }
  }
} catch (e) {
  const err = e as { code?: string; message?: string };
  if (err.code === '55P03') {
    console.error(
      `Mise à jour de la base bloquée : une autre connexion verrouille une table depuis plus de ${delaiVerrou}. ` +
        'Voir DEPLOIEMENT.md, section « Dépannage ».',
    );
  } else {
    console.error('Échec de l\'initialisation de la base :', err.message ?? e);
  }
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
if (process.exitCode) process.exit(process.exitCode);

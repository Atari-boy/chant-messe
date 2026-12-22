// Crée les tables si elles n'existent pas encore, puis applique les mises à jour : npm run db:init
import { readFileSync } from 'node:fs';
import { pool } from '../src/db';

const lire = (nom: string) => readFileSync(new URL(`../db/${nom}`, import.meta.url), 'utf8');

const existe = await pool.query("SELECT to_regclass('public.chant') AS t");
if (existe.rows[0].t) {
  await pool.query(lire('migrations.sql'));
  console.log('Schéma déjà créé ; mises à jour appliquées.');
} else {
  await pool.query(lire('schema.sql'));
  console.log('Schéma créé.');
}
await pool.end();

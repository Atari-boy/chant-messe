// Crée les tables si elles n'existent pas encore : npm run db:init
import { readFileSync } from 'node:fs';
import { pool } from '../src/db';

const existe = await pool.query("SELECT to_regclass('public.chant') AS t");
if (existe.rows[0].t) {
  console.log('Le schéma existe déjà, rien à faire.');
} else {
  await pool.query(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  console.log('Schéma créé.');
}
await pool.end();

/** Prochain dimanche (aujourd'hui s'il s'agit d'un dimanche), au format AAAA-MM-JJ. */
export function prochainDimanche(depuis: Date = new Date()): string {
  const d = new Date(depuis.getFullYear(), depuis.getMonth(), depuis.getDate());
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** « dimanche 27 décembre 2026 » à partir de AAAA-MM-JJ (sans décalage de fuseau). */
export function dateLongue(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** Nom du PDF du diaporama : « Sainte Famille 2027-03-01 » (titre de la messe + date AAAA-MM-JJ). */
export function nomPdfDiapos(titre: string, dateIso: string): string {
  return `${titre} ${dateIso.slice(0, 10)}`
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** La feuille de chant porte le même nom que le diaporama. */
export const nomPdfFeuille = nomPdfDiapos;

/** AAAA-MM-JJ + n jours (sans décalage de fuseau). */
export function ajouterJours(iso: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n));
  return d.toISOString().slice(0, 10);
}

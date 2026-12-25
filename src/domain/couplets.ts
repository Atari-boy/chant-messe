/**
 * Couplets à chanter, tels qu'écrits dans le tableau mensuel : les nombres séparés par des tirets
 * (ou virgules) sont des couplets distincts, jamais une plage :
 * « 1-2 » = couplets 1 et 2 ; « 1-3 » = couplets 1 et 3 ; « 1-2-3-4 » = 1, 2, 3 et 4 ; « 6-7 » = 6 et 7.
 * Le refrain n'est jamais filtré.
 */
export function parserCouplets(spec: string | null | undefined): Set<number> | null {
  const s = (spec ?? '').trim();
  if (!s) return null;
  const nombres = s.split(/[-–—,;\s]+/).filter(Boolean).map(Number);
  if (nombres.length === 0 || nombres.some((n) => !Number.isInteger(n) || n < 1)) return null;
  return new Set(nombres);
}

export const COUPLETS_VALIDE = /^\s*\d+(\s*[-–—,;]\s*\d+)*\s*$/;

/**
 * Garde, dans l'ordre de chant, le refrain et les couplets demandés (null = tout garder).
 * Quand des couplets disparaissent, les refrains qui les suivaient ne doivent pas s'empiler : deux refrains
 * consécutifs n'en font plus qu'un.
 */
export function filtrerSequence<T extends { type: string; numero: number | null }>(
  sequence: T[],
  couplets: Set<number> | null,
): T[] {
  if (!couplets) return sequence;
  const gardes = sequence.filter((p) => p.type !== 'couplet' || (p.numero != null && couplets.has(p.numero)));
  return gardes.filter((p, i) => !(p.type === 'refrain' && gardes[i - 1]?.type === 'refrain'));
}

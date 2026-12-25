/**
 * Couplets à chanter, tels qu'écrits dans le tableau mensuel : « 1-2 », « 3-5 », « 1-2-3 », « 1-7 ».
 * Deux nombres = plage (1-7 : couplets 1 à 7) ; trois nombres ou plus, ou séparés par , ou ; = liste.
 * Le refrain n'est jamais filtré.
 */
export function parserCouplets(spec: string | null | undefined): Set<number> | null {
  const s = (spec ?? '').trim();
  if (!s) return null;
  const nombres = s.split(/[-–—,;\s]+/).filter(Boolean).map(Number);
  if (nombres.length === 0 || nombres.some((n) => !Number.isInteger(n) || n < 1)) return null;
  const separateurs = /[,;]/.test(s);
  if (nombres.length === 2 && !separateurs && nombres[0]! <= nombres[1]!) {
    const [a, b] = nombres as [number, number];
    return new Set(Array.from({ length: b - a + 1 }, (_, i) => a + i));
  }
  return new Set(nombres);
}

export const COUPLETS_VALIDE = /^\s*\d+(\s*[-–—,;]\s*\d+)*\s*$/;

/** Garde, dans l'ordre de chant, le refrain et les couplets demandés (null = tout garder). */
export function filtrerSequence<T extends { type: string; numero: number | null }>(
  sequence: T[],
  couplets: Set<number> | null,
): T[] {
  if (!couplets) return sequence;
  return sequence.filter((p) => p.type !== 'couplet' || (p.numero != null && couplets.has(p.numero)));
}

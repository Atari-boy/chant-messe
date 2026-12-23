import { PDFDocument, rgb } from 'pdf-lib';

const L = 720;
const H = 540;

export type EtapeDiapo = { genere: true } | { genere: false; pdf: Buffer };

/**
 * Assemble le diaporama : les pages générées (une par diapositive non-PDF, dans l'ordre) et les PDF insérés.
 * Chaque page d'un PDF inséré est redimensionnée pour tenir dans une page 4:3 (720 x 540 pt) sur le même fond.
 */
export async function fusionnerDiaporama(genere: Buffer | null, etapes: EtapeDiapo[], fond: string): Promise<Buffer> {
  const sortie = await PDFDocument.create();
  const source = genere ? await PDFDocument.load(genere) : null;
  const couleur = rgb(
    parseInt(fond.slice(1, 3), 16) / 255,
    parseInt(fond.slice(3, 5), 16) / 255,
    parseInt(fond.slice(5, 7), 16) / 255,
  );
  let suivante = 0;
  for (const etape of etapes) {
    if (etape.genere) {
      const [page] = await sortie.copyPages(source!, [suivante++]);
      sortie.addPage(page!);
      continue;
    }
    const insere = await PDFDocument.load(etape.pdf);
    for (const page of insere.getPages()) {
      const p = sortie.addPage([L, H]);
      p.drawRectangle({ x: 0, y: 0, width: L, height: H, color: couleur });
      if (!page.node.Contents()) continue; // page blanche (sans contenu) : on garde le fond seul
      const embarquee = await sortie.embedPage(page);
      const echelle = Math.min(L / embarquee.width, H / embarquee.height);
      const w = embarquee.width * echelle;
      const h = embarquee.height * echelle;
      // Fond blanc sous la page : un PDF est transparent par défaut (texte noir illisible sur fond bleu)
      p.drawRectangle({ x: (L - w) / 2, y: (H - h) / 2, width: w, height: h, color: rgb(1, 1, 1) });
      p.drawPage(embarquee, { x: (L - w) / 2, y: (H - h) / 2, width: w, height: h });
    }
  }
  return Buffer.from(await sortie.save());
}

/** Vérifie qu'un fichier est un PDF lisible et non chiffré ; renvoie son nombre de pages. */
export async function compterPages(pdf: Buffer): Promise<number> {
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('Ce fichier n\'est pas un PDF');
  const doc = await PDFDocument.load(pdf);
  const n = doc.getPageCount();
  if (n < 1) throw new Error('Ce PDF ne contient aucune page');
  return n;
}

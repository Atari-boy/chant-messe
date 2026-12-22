import PDFDocument from 'pdfkit';
import type { Bloc } from '../domain/feuille';

/**
 * Feuille de chant : A4 portrait, deux colonnes, texte en gras, étiquette discrète
 * au-dessus de chaque bloc, filet de séparation. Les blocs ne sont pas coupés entre
 * deux colonnes (sauf s'ils sont plus hauts qu'une colonne entière).
 */
export interface OptionsPdf {
  tailleTexte?: number;
  tailleEtiquette?: number;
  marge?: number;
  gouttiere?: number;
}

export function genererFeuillePdf(titreDocument: string, blocs: Bloc[], opts: OptionsPdf = {}): Promise<Buffer> {
  const sT = opts.tailleTexte ?? 10.5;
  const sE = opts.tailleEtiquette ?? 8.5;
  const marge = opts.marge ?? 36;
  const gouttiere = opts.gouttiere ?? 28;
  const margeHB = 28;
  const padHaut = 4;
  const padBas = 4;
  const FONT_TEXTE = 'Helvetica-Bold';
  const FONT_ETIQ = 'Helvetica';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: margeHB, bottom: margeHB, left: marge, right: marge },
      info: { Title: titreDocument, Creator: 'chants-messe' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const colW = (doc.page.width - 2 * marge - gouttiere) / 2;
    const haut = margeHB;
    const bas = doc.page.height - margeHB;
    let col = 0;
    let y = haut;

    const x = () => marge + col * (colW + gouttiere);
    const nouvelleColonne = () => {
      col += 1;
      if (col > 1) {
        doc.addPage();
        col = 0;
      }
      y = haut;
    };
    const hauteur = (t: string, font: string, size: number) => {
      doc.font(font).fontSize(size);
      return doc.heightOfString(t, { width: colW });
    };
    const ecrire = (t: string, font: string, size: number, h: number) => {
      doc.font(font).fontSize(size).fillColor('black').text(t, x(), y, { width: colW });
      y += h;
    };
    // Filet simple entre les parties d'un même chant, DOUBLE entre deux chants
    const filet = (double: boolean) => {
      doc.save().lineWidth(0.5).strokeColor('black');
      doc.moveTo(x(), y).lineTo(x() + colW, y).stroke();
      if (double) doc.moveTo(x(), y + 2).lineTo(x() + colW, y + 2).stroke();
      doc.restore();
      y += double ? 3 : 1;
    };

    for (const bloc of blocs) {
      const estTitre = bloc.style === 'titre';
      const fontT = estTitre ? FONT_ETIQ : FONT_TEXTE;
      const sizeT = estTitre ? sE + 1 : sT;
      const hE = bloc.etiquette ? hauteur(bloc.etiquette, FONT_ETIQ, sE) + 1 : 0;
      const hT = bloc.texte ? hauteur(bloc.texte, fontT, sizeT) : 0;
      const total = padHaut + hE + hT + padBas + (estTitre ? 0 : bloc.separateur === 'double' ? 3 : 1);

      if (y + total > bas && y > haut) {
        // Le bloc ne tient pas dans le reste de la colonne
        if (total <= bas - haut) nouvelleColonne();
      }

      if (total <= bas - haut) {
        y += padHaut;
        if (bloc.etiquette) ecrire(bloc.etiquette, FONT_ETIQ, sE, hE);
        if (bloc.texte) ecrire(bloc.texte, fontT, sizeT, hT);
        y += padBas;
        if (!estTitre) filet(bloc.separateur === 'double');
      } else {
        // Bloc plus haut qu'une colonne : écriture ligne à ligne, avec passage de colonne
        const lignes = [
          ...(bloc.etiquette ? [{ t: bloc.etiquette, f: FONT_ETIQ, s: sE }] : []),
          ...bloc.texte.split('\n').map((t) => ({ t, f: fontT, s: sizeT })),
        ];
        y += padHaut;
        for (const l of lignes) {
          const h = hauteur(l.t || ' ', l.f, l.s);
          if (y + h > bas) nouvelleColonne();
          ecrire(l.t, l.f, l.s, h);
        }
        y += padBas;
        if (!estTitre) filet(bloc.separateur === 'double');
      }
    }
    doc.end();
  });
}

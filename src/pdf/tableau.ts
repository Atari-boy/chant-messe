import PDFDocument from 'pdfkit';
import type { TableauAGenerer } from '../domain/tableau-mensuel';

/** Tableau mensuel : A4 paysage, grille fine, titre centré, communs en en-tête. */
export function genererTableauPdf(t: TableauAGenerer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30, info: { Title: t.titre, Creator: 'chants-messe' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const G = 30;
    const largeur = doc.page.width - 2 * G;
    const bas = doc.page.height - G;
    const taille = 9;
    const pad = 3;
    const wDate = 78;
    const wCol = (largeur - wDate) / t.colonnes.length;
    const largeurs: number[] = [wDate, ...t.colonnes.map(() => wCol)];

    let y = G;
    doc.font('Helvetica-Bold').fontSize(14).fillColor('black');
    doc.text(`${t.titre}        Année  ${t.annee_liturgique}`, G, y, { width: largeur, align: 'center' });
    y = doc.y + 10;

    // communs en en-tête (deux lignes équilibrées)
    const communs = t.communs.filter((c) => c.titre).map((c) => `${c.nom} : ${c.titre}`);
    if (communs.length) {
      const moitie = Math.ceil(communs.length / 2);
      for (const ligne of [communs.slice(0, moitie), communs.slice(moitie)]) {
        if (!ligne.length) continue;
        doc.font('Helvetica-Bold').fontSize(10).text(ligne.join('     –  '), G, y, { width: largeur, align: 'center' });
        y = doc.y + 2;
      }
      y += 8;
    }

    // bordures dessinées comme de fins rectangles pleins (comme les tableaux reçus : l'import peut les relire)
    const cadre = (x: number, yy: number, w: number, h: number) => {
      const e = 0.6;
      for (const [rx, ry, rw, rh] of [[x, yy, w, e], [x, yy + h - e, w, e], [x, yy, e, h], [x + w - e, yy, e, h]] as const) doc.rect(rx, ry, rw, rh).fill('black');
    };
    const entete = () => {
      const h = 16;
      let x = G;
      [`${t.annee}`, ...t.colonnes].forEach((c, i) => {
        cadre(x, y, largeurs[i]!, h);
        doc.font('Helvetica-Bold').fontSize(taille).fillColor('black').text(c, x, y + 4, { width: largeurs[i]!, align: 'center' });
        x += largeurs[i]!;
      });
      y += h;
    };
    entete();

    for (const l of t.lignes) {
      const blocs: { texte: string; rouge: boolean }[][] = [
        [
          { texte: l.date, rouge: false },
          { texte: l.titre, rouge: false },
          ...l.particularites.map((p) => ({ texte: p, rouge: true })),
        ],
        ...l.cellules.map((c) => c.lignes.map((texte) => ({ texte, rouge: false }))),
      ];
      const hauteurs = blocs.map((b, i) => {
        doc.font('Helvetica').fontSize(taille);
        return b.reduce((s, p) => s + doc.heightOfString(p.texte, { width: largeurs[i]! - 2 * pad }), 0) + 2 * pad;
      });
      const h = Math.max(24, ...hauteurs);
      if (y + h > bas) {
        doc.addPage();
        y = G;
        entete();
      }
      let x = G;
      blocs.forEach((b, i) => {
        cadre(x, y, largeurs[i]!, h);
        let yy = y + pad;
        for (const p of b) {
          doc.font('Helvetica').fontSize(taille).fillColor(p.rouge ? '#cc0000' : 'black');
          doc.text(p.texte, x + pad, yy, { width: largeurs[i]! - 2 * pad });
          yy = doc.y;
        }
        x += largeurs[i]!;
      });
      y += h;
    }
    doc.end();
  });
}

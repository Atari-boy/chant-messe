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

    // contenu de chaque ligne : une liste de paragraphes par colonne (la 1re colonne : date, titre, écarts en rouge)
    const lignesBlocs = t.lignes.map((l) => [
      [
        { texte: l.date, rouge: false },
        { texte: l.titre, rouge: false },
        ...l.particularites.map((p) => ({ texte: p, rouge: true })),
      ],
      ...l.cellules.map((c) => c.lignes.map((texte) => ({ texte, rouge: false }))),
    ]);
    const mesurer = (taille: number) =>
      lignesBlocs.map((blocs) => {
        const hauteurs = blocs.map((b, i) => {
          doc.font('Helvetica').fontSize(taille);
          return b.reduce((s2, p) => s2 + doc.heightOfString(p.texte, { width: largeurs[i]! - 2 * pad }), 0) + 2 * pad;
        });
        return Math.max(taille * 2.6, ...hauteurs);
      });
    const hEntete = 22;
    const dispo = bas - y - hEntete;

    // la plus grande police (13 → 8) pour laquelle tout tient sur la page, puis les lignes sont étirées
    // pour que le tableau occupe toute la hauteur
    let taille = 8;
    let hauteurs = mesurer(taille);
    for (let tl = 13; tl >= 8; tl -= 0.5) {
      const h = mesurer(tl);
      if (h.reduce((a, b) => a + b, 0) <= dispo) {
        taille = tl;
        hauteurs = h;
        break;
      }
    }
    const total = hauteurs.reduce((a, b) => a + b, 0);
    if (total <= dispo) {
      const extra = (dispo - total) / hauteurs.length;
      hauteurs = hauteurs.map((h) => h + extra);
    }

    // bordures dessinées comme de fins rectangles pleins (comme les tableaux reçus : l'import peut les relire)
    const cadre = (x: number, yy: number, w: number, h: number) => {
      const e = 0.6;
      for (const [rx, ry, rw, rh] of [[x, yy, w, e], [x, yy + h - e, w, e], [x, yy, e, h], [x + w - e, yy, e, h]] as const) doc.rect(rx, ry, rw, rh).fill('black');
    };
    const entete = () => {
      let x = G;
      [`${t.annee}`, ...t.colonnes].forEach((c, i) => {
        cadre(x, y, largeurs[i]!, hEntete);
        doc.font('Helvetica-Bold').fontSize(taille).fillColor('black').text(c, x, y + (hEntete - taille) / 2 - 0.5, { width: largeurs[i]!, align: 'center' });
        x += largeurs[i]!;
      });
      y += hEntete;
    };
    entete();

    lignesBlocs.forEach((blocs, k) => {
      const h = hauteurs[k]!;
      if (y + h > bas + 0.5) {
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
    });
    doc.end();
  });
}

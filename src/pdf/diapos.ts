import PDFDocument from 'pdfkit';
import type { Diapo } from '../domain/diapos';
import { fusionnerDiaporama, type EtapeDiapo } from './fusion';

/**
 * Diaporama : une page 4:3 (720 x 540 pt) par diapositive, fond bleu marine,
 * texte blanc en gras aligné à gauche, bloc centré. La taille du texte diminue
 * automatiquement pour qu'un texte long tienne dans la diapositive.
 * 1re diapositive de type « image » : image en haut, texte en dessous.
 */
export interface OptionsDiaposPdf {
  fond?: string;
  tailleMax?: number;
  tailleMin?: number;
}

const L = 720;
const H = 540;

/**
 * Diaporama complet. `pdfs` : contenu des PDF désignés par les diapositives de type « pdf »
 * (leurs pages sont insérées à cet endroit, redimensionnées en 4:3).
 */
export async function genererDiaposPdf(
  titreDocument: string,
  diapos: Diapo[],
  image: Buffer | null,
  opts: OptionsDiaposPdf = {},
  pdfs: Map<number, Buffer> = new Map(),
): Promise<Buffer> {
  if (!diapos.some((d) => d.type === 'pdf')) return genererPagesGenerees(titreDocument, diapos, image, opts);
  const etapes: EtapeDiapo[] = diapos.map((d) => {
    if (d.type !== 'pdf') return { genere: true };
    const pdf = d.pdf_id ? pdfs.get(d.pdf_id) : undefined;
    if (!pdf) throw new Error(`PDF ${d.pdf_id} introuvable pour la diapositive`);
    return { genere: false, pdf };
  });
  const generees = diapos.filter((d) => d.type !== 'pdf');
  const buffer = generees.length ? await genererPagesGenerees(titreDocument, generees, image, opts) : null;
  return fusionnerDiaporama(buffer, etapes, opts.fond ?? '#000066');
}

function genererPagesGenerees(
  titreDocument: string,
  diapos: Diapo[],
  image: Buffer | null,
  opts: OptionsDiaposPdf,
): Promise<Buffer> {
  const fond = opts.fond ?? '#000066';
  const tailleMax = opts.tailleMax ?? 36;
  const tailleMin = opts.tailleMin ?? 16;
  const FONT = 'Helvetica-Bold';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [L, H],
      margin: 0,
      autoFirstPage: false,
      info: { Title: titreDocument, Creator: 'chants-messe' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    /** Plus grande taille ≤ tailleMax pour laquelle le texte tient dans (largeur x hauteur). */
    const ajuster = (texte: string, largeur: number, hauteur: number) => {
      let taille = tailleMax;
      for (; taille > tailleMin; taille -= 1) {
        doc.font(FONT).fontSize(taille);
        if (doc.heightOfString(texte, { width: largeur }) <= hauteur) break;
      }
      doc.font(FONT).fontSize(taille);
      return taille;
    };

    for (const d of diapos) {
      doc.addPage();
      doc.rect(0, 0, L, H).fill(fond);
      doc.fillColor('white');
      if (d.type === 'vide') continue;

      let imageBas = 0;
      if (d.type === 'image' && image) {
        try {
          const img = (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(image);
          const echelle = Math.min(316 / img.width, 300 / img.height);
          const w = img.width * echelle;
          const h = img.height * echelle;
          doc.image(image, (L - w) / 2, 14, { width: w, height: h });
          imageBas = 14 + h;
        } catch {
          imageBas = 0; // image illisible : on affiche le texte seul
        }
      }

      const texte = d.texte ?? '';
      if (!texte) continue;

      if (imageBas > 0) {
        // texte sous l'image, pleine largeur, aligné à gauche
        const marge = 22;
        const haut = imageBas + 12;
        const dispo = H - 14 - haut;
        const taille = ajuster(texte, L - 2 * marge, dispo);
        doc.font(FONT).fontSize(taille).text(texte, marge, haut, { width: L - 2 * marge, align: 'left' });
      } else {
        // bloc centré (lignes alignées à gauche), comme dans le diaporama fait à la main
        const margeH = 56;
        const largeurMax = L - 2 * margeH;
        const taille = ajuster(texte, largeurMax, H - 60);
        doc.font(FONT).fontSize(taille);
        const largeurBloc = Math.min(
          largeurMax,
          Math.max(...texte.split('\n').map((l) => doc.widthOfString(l))) + 4,
        );
        const hauteurBloc = doc.heightOfString(texte, { width: largeurBloc });
        doc.text(texte, (L - largeurBloc) / 2, (H - hauteurBloc) / 2, { width: largeurBloc, align: 'left' });
      }
    }
    if (diapos.length === 0) doc.addPage();
    doc.end();
  });
}

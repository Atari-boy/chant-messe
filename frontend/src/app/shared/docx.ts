import { unzipSync, strFromU8 } from 'fflate';

/**
 * Lit les lignes de texte d'un document Word (.docx) : chaque paragraphe donne une ou plusieurs lignes
 * (les retours à la ligne forcés `<w:br/>` coupent aussi), les tabulations sont conservées en tête de ligne.
 */
export function lignesDepuisXml(xml: string): string[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Document Word illisible.');
  const lignes: string[] = [];
  for (const p of Array.from(doc.getElementsByTagName('w:p'))) {
    let courante = '';
    const parcourir = (n: Node) => {
      for (const e of Array.from(n.childNodes)) {
        if (e.nodeType !== 1) continue;
        const el = e as Element;
        switch (el.nodeName) {
          case 'w:t':
            courante += el.textContent ?? '';
            break;
          case 'w:tab':
            courante += '\t';
            break;
          case 'w:br':
          case 'w:cr':
            lignes.push(courante);
            courante = '';
            break;
          default:
            parcourir(el);
        }
      }
    };
    parcourir(p);
    lignes.push(courante);
  }
  return lignes;
}

export function lignesDepuisDocx(contenu: ArrayBuffer | Uint8Array): string[] {
  const octets = contenu instanceof Uint8Array ? contenu : new Uint8Array(contenu);
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(octets, { filter: (f) => f.name === 'word/document.xml' });
  } catch {
    throw new Error('Ce fichier n\'est pas un document Word (.docx) valide.');
  }
  const xml = fichiers['word/document.xml'];
  if (!xml) throw new Error('Ce fichier n\'est pas un document Word (.docx) valide.');
  return lignesDepuisXml(strFromU8(xml));
}

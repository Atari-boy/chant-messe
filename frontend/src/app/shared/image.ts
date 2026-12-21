/**
 * Réduit une image (JPEG/PNG/WebP...) à une taille raisonnable avant l'envoi :
 * 1000 px maximum sur le grand côté, JPEG, moins de ~900 Ko (limite du serveur : 1 Mo).
 */
export async function redimensionnerImage(fichier: Blob, maxCote = 1000, maxOctets = 900_000): Promise<Blob> {
  const bitmap = await createImageBitmap(fichier);
  const echelle = Math.min(1, maxCote / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * echelle));
  canvas.height = Math.max(1, Math.round(bitmap.height * echelle));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Impossible de traiter l\'image dans ce navigateur.');
  ctx.fillStyle = '#ffffff'; // fond pour les PNG transparents
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  for (let qualite = 0.88; qualite >= 0.4; qualite -= 0.12) {
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', qualite));
    if (blob && blob.size <= maxOctets) return blob;
  }
  throw new Error('Image trop lourde même après réduction. Essayez une image plus petite.');
}

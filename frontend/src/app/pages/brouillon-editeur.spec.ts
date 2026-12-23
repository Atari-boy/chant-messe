import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../api.service';
import { BrouillonEditeur } from './brouillon-editeur';

describe('BrouillonEditeur', () => {
  const api = {
    lireBrouillonFeuille: vi.fn(),
    enregistrerBrouillonFeuille: vi.fn(),
    lireBrouillonDiapos: vi.fn(),
    enregistrerBrouillonDiapos: vi.fn(),
    telechargerPdf: vi.fn(),
    lireMesse: vi.fn(),
    envoyerPdf: vi.fn(),
  };

  async function creer(type: 'feuille' | 'diapos') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: new Map([['id', '7'], ['type', type]]) } } },
      ],
    });
    const f = TestBed.createComponent(BrouillonEditeur);
    await f.whenStable();
    f.detectChanges();
    return f;
  }
  const racine = (f: { nativeElement: HTMLElement }) => f.nativeElement;
  const bouton = (f: { nativeElement: HTMLElement }, debut: string) =>
    [...racine(f).querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(debut))!;
  const ecrire = async (f: Awaited<ReturnType<typeof creer>>, sel: string, v: string) => {
    const c = racine(f).querySelector<HTMLTextAreaElement | HTMLInputElement>(sel)!;
    c.value = v;
    c.dispatchEvent(new Event('input'));
    await f.whenStable();
    f.detectChanges();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api.lireMesse.mockResolvedValue({ titre: 'Sainte Famille', date_messe: '2027-03-01' });
    api.lireBrouillonFeuille.mockResolvedValue({
      blocs: [
        { style: 'titre', etiquette: null, texte: 'Fête 27/12/2026' },
        { style: 'bloc', etiquette: 'Ouverture : refrain :', texte: 'Texte A' },
      ],
    });
    api.enregistrerBrouillonFeuille.mockImplementation(async (_id: number, blocs: unknown[]) => ({ blocs }));
    api.lireBrouillonDiapos.mockResolvedValue({
      diapos: [
        { type: 'image', texte: null },
        { type: 'vide', texte: null },
        { type: 'texte', texte: 'Seigneur' },
      ],
    });
    api.enregistrerBrouillonDiapos.mockImplementation(async (_id: number, diapos: unknown[]) => ({ diapos }));
  });

  it('feuille : modifie le texte, déplace et enregistre le tout', async () => {
    const f = await creer('feuille');
    expect(racine(f).querySelectorAll('li.element').length).toBe(2);
    expect(bouton(f, 'Enregistrer').disabled).toBe(true);

    await ecrire(f, 'textarea[aria-label="Texte du bloc 2"]', 'Texte B corrigé');
    expect(bouton(f, 'Enregistrer').disabled).toBe(false);
    racine(f).querySelector<HTMLButtonElement>('button[aria-label="Monter 2"]')!.click();
    f.detectChanges();
    bouton(f, 'Enregistrer').click();
    await f.whenStable();

    const blocs = api.enregistrerBrouillonFeuille.mock.calls[0]![1];
    expect(api.enregistrerBrouillonFeuille.mock.calls[0]![0]).toBe(7);
    expect(blocs.map((b: { texte: string }) => b.texte)).toEqual(['Texte B corrigé', 'Fête 27/12/2026']);
    expect(blocs[0].etiquette).toBe('Ouverture : refrain :');
    expect(blocs.map((b: { separateur: string }) => b.separateur)).toEqual(['double', 'double']);
    expect(blocs[1].etiquette).toBeNull();
  });

  it('feuille : le filet sous un bloc se règle (simple / double)', async () => {
    const f = await creer('feuille');
    const choix = racine(f).querySelector<HTMLSelectElement>('select[aria-label="Filet sous le bloc 2"]')!;
    expect(choix.value).toBe('double');
    choix.value = 'simple';
    choix.dispatchEvent(new Event('change'));
    await f.whenStable();
    f.detectChanges();
    bouton(f, 'Enregistrer').click();
    await f.whenStable();
    expect(api.enregistrerBrouillonFeuille.mock.calls[0]![1][1].separateur).toBe('simple');
  });

  it('feuille : ajoute et supprime des blocs', async () => {
    const f = await creer('feuille');
    bouton(f, '+ Bloc ici').click();
    f.detectChanges();
    expect(racine(f).querySelectorAll('li.element').length).toBe(3);
    racine(f).querySelector<HTMLButtonElement>('button[aria-label="Supprimer 1"]')!.click();
    f.detectChanges();
    expect(racine(f).querySelectorAll('li.element').length).toBe(2);
  });

  it('diapos : une diapositive de texte vide bloque l\'enregistrement', async () => {
    const f = await creer('diapos');
    expect(racine(f).querySelectorAll('li.element').length).toBe(3);
    bouton(f, '+ Diapositive de texte').click();
    f.detectChanges();
    expect(racine(f).textContent).toContain('est vide');
    await ecrire(f, 'textarea[aria-label="Texte de la diapositive 2"]', 'Gloire à Dieu');
    expect(racine(f).textContent).not.toContain('est vide');
    bouton(f, 'Enregistrer').click();
    await f.whenStable();
    expect(api.enregistrerBrouillonDiapos.mock.calls[0]![1]).toEqual([
      { type: 'image', texte: null },
      { type: 'texte', texte: 'Gloire à Dieu' },
      { type: 'vide', texte: null },
      { type: 'texte', texte: 'Seigneur' },
    ]);
  });

  it('diapos : insère un PDF envoyé après une diapositive et l\'enregistre', async () => {
    api.envoyerPdf.mockResolvedValue({ id: 42, nom: 'Affiche.pdf', nb_pages: 2 });
    const f = await creer('diapos');
    const champ = racine(f).querySelector<HTMLInputElement>('input[type=file]')!; // sous la diapositive 1
    const fichier = new File(['%PDF-1.4'], 'Affiche.pdf', { type: 'application/pdf' });
    Object.defineProperty(champ, 'files', { value: [fichier], configurable: true });
    champ.dispatchEvent(new Event('change'));
    await f.whenStable();
    f.detectChanges();
    expect(api.envoyerPdf).toHaveBeenCalledWith(7, fichier);
    expect(racine(f).textContent).toContain('Affiche.pdf — 2 pages');
    expect(racine(f).querySelectorAll('li.element').length).toBe(4);
    bouton(f, 'Enregistrer').click();
    await f.whenStable();
    expect(api.enregistrerBrouillonDiapos.mock.calls[0]![1].map((d: { type: string }) => d.type)).toEqual(['image', 'pdf', 'vide', 'texte']);
    expect(api.enregistrerBrouillonDiapos.mock.calls[0]![1][1]).toEqual({ type: 'pdf', texte: null, pdf_id: 42 });
  });
});

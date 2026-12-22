import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../api.service';
import { ChantEditeur } from './chant-editeur';

describe('ChantEditeur (nouveau chant)', () => {
  const api = {
    sectionsModele: vi.fn(),
    creerChant: vi.fn(),
    modifierChant: vi.fn(),
    lireChant: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api.sectionsModele.mockResolvedValue([
      { id: 1, ordre: 1, nom: 'Ouverture' },
      { id: 14, ordre: 14, nom: 'Envoi' },
    ]);
    api.creerChant.mockResolvedValue({ id: 1 });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: new Map() } } },
      ],
    });
  });

  async function creer() {
    const fixture = TestBed.createComponent(ChantEditeur);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement;
  const bouton = (f: { nativeElement: HTMLElement }, texte: string) =>
    [...el(f).querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim().startsWith(texte))!;
  const saisir = async (f: Awaited<ReturnType<typeof creer>>, selecteur: string, valeur: string) => {
    const champ = el(f).querySelector<HTMLInputElement | HTMLTextAreaElement>(selecteur)!;
    champ.value = valeur;
    champ.dispatchEvent(new Event('input'));
    await f.whenStable();
    f.detectChanges();
  };

  it('démarre vide : enregistrement impossible et problèmes listés', async () => {
    const f = await creer();
    expect(bouton(f, 'Enregistrer').disabled).toBe(true);
    expect(el(f).textContent).toContain('Le titre est obligatoire.');
    expect(el(f).textContent).toContain('Ajoutez au moins un refrain ou un couplet.');
  });

  it('assemble un chant, génère l\'ordre habituel et l\'enregistre', async () => {
    const f = await creer();
    await saisir(f, '#c-titre', 'Mon chant');
    bouton(f, '+ Refrain').click();
    bouton(f, '+ Couplet').click();
    bouton(f, '+ Couplet').click();
    f.detectChanges();
    const zones = el(f).querySelectorAll<HTMLTextAreaElement>('.partie textarea');
    expect(zones.length).toBe(3);
    for (const [i, z] of [...zones].entries()) {
      z.value = `Paroles ${i}`;
      z.dispatchEvent(new Event('input'));
    }
    await f.whenStable();
    f.detectChanges();
    bouton(f, 'Générer l\'ordre habituel').click();
    f.detectChanges();
    const ordre = [...el(f).querySelectorAll('.ordre li > span:nth-child(2)')].map((s) => s.textContent);
    expect(ordre).toEqual(['Refrain', 'Couplet 1', 'Refrain', 'Couplet 2', 'Refrain']);
    expect(bouton(f, '+ Refrain').disabled).toBe(true); // un seul refrain

    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(bouton(f, 'Enregistrer').disabled).toBe(false);
    bouton(f, 'Enregistrer').click();
    await f.whenStable();
    expect(api.creerChant).toHaveBeenCalledWith({
      titre: 'Mon chant',
      auteur: null,
      notes: null,
      url_ecoute: null,
      url_partition: null,
      parties: [
        { cle: 'refrain', type: 'refrain', numero: null, texte: 'Paroles 0' },
        { cle: 'c1', type: 'couplet', numero: 1, texte: 'Paroles 1' },
        { cle: 'c2', type: 'couplet', numero: 2, texte: 'Paroles 2' },
      ],
      sequence: ['refrain', 'c1', 'refrain', 'c2', 'refrain'],
      sections_habituelles: [],
    });
    expect(nav).toHaveBeenCalledWith(['/chants']);
  });

  it('signale une partie absente de l\'ordre de chant', async () => {
    const f = await creer();
    bouton(f, '+ Couplet').click();
    bouton(f, '+ Couplet').click();
    f.detectChanges();
    bouton(f, '+ Couplet 1').click();
    f.detectChanges();
    expect(el(f).textContent).toContain('« Couplet 2 » n\'est pas dans l\'ordre de chant.');
  });
});

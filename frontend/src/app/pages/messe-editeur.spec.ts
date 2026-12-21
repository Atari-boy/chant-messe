import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../api.service';
import { Messe, Section } from '../models';
import { MesseEditeur } from './messe-editeur';

const section = (id: number, nom: string, extra: Partial<Section> = {}): Section => ({
  id,
  position: id,
  nom,
  section_modele_id: id,
  chant_id: null,
  chant_titre: null,
  texte_libre: null,
  texte_diapos: null,
  afficher_diapos: true,
  ...extra,
});

const messe: Messe = {
  id: 5,
  titre: 'Messe test',
  date_messe: '2026-12-27',
  preambule: null,
  a_une_image: false,
  a_brouillon_feuille: false,
  a_brouillon_diapos: false,
  brouillons_le: null,
  cree_le: '2026-12-01T10:00:00Z',
  modifie_le: '2026-12-01T10:00:00Z',
  sections: [
    section(1, 'Ouverture', { chant_id: 9, chant_titre: 'Peuple fidèle' }),
    section(2, 'Kyrie'),
    section(3, 'Psaume', { texte_libre: 'Texte' }),
  ],
};

describe('MesseEditeur', () => {
  const api = {
    lireMesse: vi.fn(),
    sectionsModele: vi.fn(),
    reordonnerSections: vi.fn(),
    modifierSection: vi.fn(),
    genererBrouillon: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    api.lireMesse.mockResolvedValue(structuredClone(messe));
    api.sectionsModele.mockResolvedValue([{ id: 1, ordre: 1, nom: 'Ouverture' }]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: api },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: new Map([['id', '5']]) } } },
      ],
    });
  });

  async function creer() {
    const fixture = TestBed.createComponent(MesseEditeur);
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('affiche les sections, le chant choisi et signale les sections à compléter', async () => {
    const el: HTMLElement = (await creer()).nativeElement;
    expect(el.querySelectorAll('li.section').length).toBe(3);
    expect(el.querySelector('.chant-choisi strong')?.textContent).toContain('Peuple fidèle');
    expect(el.querySelectorAll('li.section.a-completer').length).toBe(1); // Kyrie
    expect(el.textContent).toContain('1 section(s) à compléter');
  });

  it('descendre une section enregistre le nouvel ordre', async () => {
    api.reordonnerSections.mockResolvedValue([messe.sections[1], messe.sections[0], messe.sections[2]]);
    const fixture = await creer();
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('button[aria-label="Descendre Ouverture"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.reordonnerSections).toHaveBeenCalledWith(5, [2, 1, 3]);
    const noms = [...el.querySelectorAll<HTMLInputElement>('input.nom')].map((i) => i.value);
    expect(noms).toEqual(['Kyrie', 'Ouverture', 'Psaume']);
  });

  it('les boutons de téléchargement sont désactivés tant qu\'il n\'y a pas de brouillon', async () => {
    const el: HTMLElement = (await creer()).nativeElement;
    const boutons = [...el.querySelectorAll<HTMLButtonElement>('.doc button')].filter((b) => b.textContent?.includes('Télécharger'));
    expect(boutons.length).toBe(2);
    expect(boutons.every((b) => b.disabled)).toBe(true);
  });
});

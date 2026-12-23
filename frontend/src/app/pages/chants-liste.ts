import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { ChantResume, SectionModele } from '../models';
import { supprimerChantAvecConfirmation } from '../shared/suppression-chant';

@Component({
  selector: 'app-chants-liste',
  imports: [RouterLink],
  template: `
    <h1>Bibliothèque de chants</h1>

    <div class="barre-outils">
      <div class="recherche">
        <label for="recherche">Rechercher (titre ou auteur)</label>
        <input id="recherche" type="search" placeholder="ex. Peuple fidèle" (input)="saisie($any($event.target).value)" />
      </div>
      <div class="recherche">
        <label for="filtre-section">Section</label>
        <select id="filtre-section" (change)="filtrerSection($any($event.target).value)">
          <option value="">Toutes</option>
          @for (m of modeles(); track m.id) {
            <option [value]="m.id">{{ m.nom }}</option>
          }
        </select>
      </div>
      <a class="btn" routerLink="/chants/import" style="text-decoration:none;color:inherit;display:inline-flex;align-items:center">Importer des chants…</a>
      <a class="btn btn-primaire" routerLink="/chants/nouveau" style="text-decoration:none;display:inline-flex;align-items:center">Nouveau chant</a>
    </div>

    @if (erreur()) {
      <p class="alerte alerte-erreur" role="alert">{{ erreur() }}</p>
    }

    @if (chargement()) {
      <p class="vide-liste">Chargement…</p>
    } @else if (chants().length === 0) {
      <p class="vide-liste carte">
        {{ requete() || section() ? 'Aucun chant ne correspond à la recherche.' : 'La bibliothèque est vide. Ajoutez votre premier chant.' }}
      </p>
    } @else {
      <p class="compteur" role="status">{{ chants().length }} chant(s){{ requete() || section() ? ' trouvé(s)' : '' }}</p>
      <ul class="liste-messes">
        @for (c of chants(); track c.id) {
          <li class="carte ligne-chant">
            <div class="infos">
              <a [routerLink]="['/chants', c.id]">{{ c.titre }}</a>
              @if (c.auteur) {
                <span class="auteur"> — {{ c.auteur }}</span>
              }
              @if (c.url_ecoute || c.url_partition) {
                <div class="liens-liste">
                  @if (c.url_ecoute) {
                    <a [href]="c.url_ecoute" target="_blank" rel="noopener">▶ Écouter</a>
                  }
                  @if (c.url_partition) {
                    <a [href]="c.url_partition" target="_blank" rel="noopener">♪ Partition</a>
                  }
                </div>
              }
              @if (c.sections_habituelles.length) {
                <div class="pastilles">
                  @for (nom of nomsSections(c); track nom) {
                    <span class="pastille">{{ nom }}</span>
                  }
                </div>
              }
            </div>
            <a class="btn btn-petit" [routerLink]="['/chants', c.id]" style="text-decoration:none;color:inherit">Modifier</a>
            <button class="btn btn-danger btn-petit" type="button" (click)="supprimer(c)">Supprimer</button>
          </li>
        }
      </ul>
    }
  `,
})
export class ChantsListe implements OnInit, OnDestroy {
  private api = inject(ApiService);

  protected readonly chants = signal<ChantResume[]>([]);
  protected readonly modeles = signal<SectionModele[]>([]);
  protected readonly requete = signal('');
  protected readonly section = signal(0);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal('');
  private readonly nomParId = computed(() => new Map(this.modeles().map((m) => [m.id, m.nom])));
  private minuteur: ReturnType<typeof setTimeout> | undefined;
  private numero = 0;

  async ngOnInit() {
    try {
      this.modeles.set(await this.api.sectionsModele());
    } catch {
      /* les pastilles de sections sont un confort */
    }
    await this.charger();
  }

  ngOnDestroy() {
    clearTimeout(this.minuteur);
  }

  protected nomsSections(c: ChantResume) {
    return c.sections_habituelles.map((id) => this.nomParId().get(id)).filter((n): n is string => !!n);
  }

  protected saisie(valeur: string) {
    this.requete.set(valeur.trim());
    clearTimeout(this.minuteur);
    this.minuteur = setTimeout(() => this.charger(), 250);
  }

  protected filtrerSection(valeur: string) {
    this.section.set(Number(valeur) || 0);
    this.charger();
  }

  private async charger() {
    const n = ++this.numero;
    try {
      const r = await this.api.chercherChants({ q: this.requete(), section: this.section() || undefined, limite: 1000 });
      if (n !== this.numero) return;
      this.chants.set(r);
      this.erreur.set('');
    } catch (e) {
      if (n === this.numero) this.erreur.set((e as Error).message);
    } finally {
      if (n === this.numero) this.chargement.set(false);
    }
  }

  protected async supprimer(c: ChantResume) {
    try {
      if (await supprimerChantAvecConfirmation(this.api, c)) await this.charger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }
}

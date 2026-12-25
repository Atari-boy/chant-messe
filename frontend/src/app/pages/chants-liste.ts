import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService, ErreurApi } from '../api.service';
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
      <div class="recherche">
        <label for="filtre-statut">Statut</label>
        <select id="filtre-statut" (change)="filtrerStatut($any($event.target).value)">
          <option value="">Tous</option>
          <option value="importe">Importés</option>
          <option value="a_verifier">Non vérifiés</option>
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
      <p class="compteur" role="status">{{ chants().length }} chant(s){{ requete() || section() || statut() ? ' trouvé(s)' : '' }}</p>
      <div class="barre-selection">
        <label class="case-selection"><input type="checkbox" [checked]="toutCoche()" (change)="toutSelectionner($any($event.target).checked)" /> Tout sélectionner</label>
        <button class="btn btn-danger btn-petit" type="button" [disabled]="selection().size === 0" (click)="supprimerSelection()">Supprimer la sélection ({{ selection().size }})</button>
        <button class="btn btn-danger btn-petit" type="button" (click)="supprimerTous()">Supprimer tous les chants…</button>
      </div>
      <ul class="liste-messes">
        @for (c of chants(); track c.id) {
          <li class="carte ligne-chant">
            <input type="checkbox" class="case-ligne" [checked]="selection().has(c.id)" (change)="basculer(c.id)" [attr.aria-label]="'Sélectionner ' + c.titre" />
            <div class="infos">
              <a [routerLink]="['/chants', c.id]">{{ c.titre }}</a>
              @if (c.importe) {
                <span class="pastille pastille-importe">Importé</span>
              }
              @if (c.a_verifier) {
                <span class="pastille pastille-averifier">Non vérifié</span>
                <button class="btn btn-petit" type="button" (click)="marquerVerifie(c)">Marquer comme vérifié</button>
              }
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
  protected readonly statut = signal<'' | 'importe' | 'a_verifier'>('');
  protected readonly selection = signal<ReadonlySet<number>>(new Set());
  protected readonly toutCoche = computed(() => this.chants().length > 0 && this.chants().every((c) => this.selection().has(c.id)));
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

  protected filtrerStatut(valeur: string) {
    this.statut.set(valeur === 'importe' || valeur === 'a_verifier' ? valeur : '');
    this.charger();
  }

  protected basculer(id: number) {
    const n = new Set(this.selection());
    if (!n.delete(id)) n.add(id);
    this.selection.set(n);
  }

  protected toutSelectionner(coche: boolean) {
    this.selection.set(coche ? new Set(this.chants().map((c) => c.id)) : new Set());
  }

  protected async marquerVerifie(c: ChantResume) {
    try {
      await this.api.marquerChantVerifie(c.id, false);
      await this.charger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  protected supprimerSelection() {
    const ids = [...this.selection()];
    return this.supprimerLot({ ids }, `Supprimer définitivement les ${ids.length} chant(s) sélectionné(s) ?`);
  }

  protected supprimerTous() {
    return this.supprimerLot({ tous: true }, 'Supprimer définitivement TOUS les chants de la bibliothèque (même ceux qui ne sont pas affichés) ?');
  }

  private async supprimerLot(opts: { ids?: number[]; tous?: boolean }, question: string) {
    if (!confirm(question + '\nCette action est irréversible.')) return;
    try {
      try {
        await this.api.supprimerChantsEnLot(opts);
      } catch (e) {
        if (!(e instanceof ErreurApi) || e.statut !== 409) throw e;
        const n = (e.details as { chants_utilises?: number } | undefined)?.chants_utilises ?? 0;
        if (!confirm(`${n} de ces chants sont utilisés dans des messes. Les supprimer videra ces sections (les brouillons déjà générés ne changent pas). Supprimer quand même ?`)) return;
        await this.api.supprimerChantsEnLot({ ...opts, force: true });
      }
      this.selection.set(new Set());
      await this.charger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  private async charger() {
    const n = ++this.numero;
    try {
      const r = await this.api.chercherChants({ q: this.requete(), section: this.section() || undefined, statut: this.statut() || undefined, limite: 1000 });
      if (n !== this.numero) return;
      this.chants.set(r);
      const ids = new Set(r.map((c) => c.id));
      this.selection.set(new Set([...this.selection()].filter((i) => ids.has(i))));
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

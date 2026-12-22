import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { Canevas } from '../models';

@Component({
  selector: 'app-canevas-liste',
  imports: [RouterLink],
  template: `
    <div class="entete-editeur">
      <a class="fil" routerLink="/messes">← Messes</a>
      <h1>Canevas</h1>
    </div>
    <p class="meta" style="color:var(--encre-douce)">
      Un canevas est une liste de sections (noms, ordre, affichage sur les diapositives), sans chants. Pour en créer un,
      préparez une messe puis utilisez « Enregistrer comme canevas… » dans son écran d'assemblage.
    </p>

    @if (erreur()) {
      <p class="alerte alerte-erreur" role="alert">{{ erreur() }}</p>
    }
    @if (chargement()) {
      <p class="vide-liste">Chargement…</p>
    } @else {
      <ul class="liste-messes">
        @for (c of canevas(); track c.id) {
          <li class="carte ligne-canevas">
            <div class="infos">
              <strong>{{ c.nom }}</strong>
              @if (c.par_defaut) {
                <span class="pastille">par défaut</span>
              }
              <span class="auteur"> — {{ c.nb_sections }} sections</span>
              <details>
                <summary>Voir les sections</summary>
                <ol class="sections-canevas">
                  @for (s of c.sections; track $index) {
                    <li>{{ s.nom }} @if (!s.afficher_diapos) { <em>(pas de diapositives)</em> }</li>
                  }
                </ol>
              </details>
            </div>
            <button class="btn btn-petit" type="button" (click)="renommer(c)">Renommer</button>
            <button class="btn btn-danger btn-petit" type="button" [disabled]="c.par_defaut" (click)="supprimer(c)">Supprimer</button>
          </li>
        }
      </ul>
    }
  `,
})
export class CanevasListe implements OnInit {
  private api = inject(ApiService);
  protected readonly canevas = signal<Canevas[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal('');

  async ngOnInit() {
    await this.recharger();
  }

  private async recharger() {
    try {
      this.canevas.set(await this.api.listerCanevas());
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.chargement.set(false);
    }
  }

  protected async renommer(c: Canevas) {
    const nom = window.prompt('Nouveau nom du canevas :', c.nom)?.trim();
    if (!nom || nom === c.nom) return;
    this.erreur.set('');
    try {
      await this.api.renommerCanevas(c.id, nom);
      await this.recharger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  protected async supprimer(c: Canevas) {
    if (!confirm(`Supprimer le canevas « ${c.nom} » ? Les messes déjà créées ne changent pas.`)) return;
    this.erreur.set('');
    try {
      await this.api.supprimerCanevas(c.id);
      await this.recharger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }
}

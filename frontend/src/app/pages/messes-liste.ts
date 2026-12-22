import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { Canevas, MesseResume } from '../models';
import { dateLongue, prochainDimanche } from '../shared/dates';

@Component({
  selector: 'app-messes-liste',
  imports: [RouterLink],
  template: `
    <h1>Messes</h1>

    <form class="carte creation" (submit)="creer($event, titre.value, date.value, canevas.value)">
      <div>
        <label for="nouveau-titre">Titre de la nouvelle messe</label>
        <input #titre id="nouveau-titre" required placeholder="ex. Sainte Famille" />
      </div>
      <div>
        <label for="nouvelle-date">Date</label>
        <input #date id="nouvelle-date" type="date" required [value]="dateParDefaut" />
      </div>
      <div>
        <label for="nouveau-canevas">Canevas</label>
        <select #canevas id="nouveau-canevas">
          @for (c of canevasListe(); track c.id) {
            <option [value]="c.id">{{ c.nom }} ({{ c.nb_sections }} sections)</option>
          }
        </select>
      </div>
      <button class="btn btn-primaire" type="submit" [disabled]="occupe()">Créer la messe</button>
    </form>
    <p class="lien-externe"><a routerLink="/canevas">Gérer les canevas</a></p>

    @if (erreur()) {
      <p class="alerte alerte-erreur" role="alert">{{ erreur() }}</p>
    }

    @if (chargement()) {
      <p class="vide-liste">Chargement…</p>
    } @else if (messes().length === 0) {
      <p class="vide-liste carte">Aucune messe pour l'instant. Créez la première ci-dessus.</p>
    } @else {
      <ul class="liste-messes">
        @for (m of messes(); track m.id) {
          <li class="carte ligne-messe">
            <a class="titre" [routerLink]="['/messes', m.id]">
              <strong>{{ m.titre }}</strong><br />
              <span class="date">{{ dateLongue(m.date_messe) }}</span>
            </a>
            <button class="btn btn-danger btn-petit" type="button" (click)="supprimer(m)">Supprimer</button>
          </li>
        }
      </ul>
    }
  `,
})
export class MessesListe implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);

  protected readonly messes = signal<MesseResume[]>([]);
  protected readonly canevasListe = signal<Canevas[]>([]);
  protected readonly chargement = signal(true);
  protected readonly occupe = signal(false);
  protected readonly erreur = signal('');
  protected readonly dateParDefaut = prochainDimanche();
  protected readonly dateLongue = dateLongue;

  async ngOnInit() {
    await this.recharger();
    try {
      this.canevasListe.set(await this.api.listerCanevas());
    } catch {
      // sans liste, la messe est créée avec le canevas par défaut
    }
  }

  private async recharger() {
    try {
      this.messes.set(await this.api.listerMesses());
      this.erreur.set('');
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.chargement.set(false);
    }
  }

  protected async creer(evt: Event, titre: string, date: string, canevasId = '') {
    evt.preventDefault();
    if (!titre.trim() || !date) return;
    this.occupe.set(true);
    try {
      const m = await this.api.creerMesse({ titre: titre.trim(), date_messe: date, canevas_id: canevasId ? Number(canevasId) : null });
      await this.router.navigate(['/messes', m.id]);
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }

  protected async supprimer(m: MesseResume) {
    if (!confirm(`Supprimer définitivement la messe « ${m.titre} » du ${dateLongue(m.date_messe)} ?`)) return;
    try {
      await this.api.supprimerMesse(m.id);
      await this.recharger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }
}

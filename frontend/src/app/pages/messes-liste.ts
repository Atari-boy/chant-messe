import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { Canevas, MesseResume } from '../models';
import { ajouterJours, dateLongue, prochainDimanche } from '../shared/dates';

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
    <p class="lien-externe"><a routerLink="/messes/import-tableau">Importer un tableau mensuel (PDF)</a> · <a routerLink="/canevas">Gérer les canevas</a></p>

    @if (erreur()) {
      <p class="alerte alerte-erreur" role="alert">{{ erreur() }}</p>
    }

    @if (chargement()) {
      <p class="vide-liste">Chargement…</p>
    } @else if (messes().length === 0) {
      <p class="vide-liste carte">Aucune messe pour l'instant. Créez la première ci-dessus.</p>
    } @else {
      <div class="barre-selection">
        <label class="case-selection"><input type="checkbox" [checked]="toutCoche()" (change)="toutSelectionner($any($event.target).checked)" /> Tout sélectionner</label>
        <button class="btn btn-primaire btn-petit" type="button" [disabled]="selection().size === 0 || occupe()" (click)="genererTableau()">Générer le tableau mensuel (PDF)</button>
        <button class="btn btn-danger btn-petit" type="button" [disabled]="selection().size === 0" (click)="supprimerSelection()">Supprimer la sélection ({{ selection().size }})</button>
        <button class="btn btn-danger btn-petit" type="button" (click)="supprimerToutes()">Supprimer toutes les messes…</button>
      </div>
      <ul class="liste-messes">
        @for (m of messes(); track m.id) {
          <li class="carte ligne-messe">
            <input type="checkbox" class="case-ligne" [checked]="selection().has(m.id)" (change)="basculer(m.id)" [attr.aria-label]="'Sélectionner ' + m.titre" />
            <a class="titre" [routerLink]="['/messes', m.id]">
              <strong>{{ m.titre }}</strong><br />
              <span class="date">{{ dateLongue(m.date_messe) }}</span>
            </a>
            <button class="btn btn-petit" type="button" (click)="ouvrirDuplication(m)" [attr.aria-label]="'Dupliquer ' + m.titre">Dupliquer</button>
            <button class="btn btn-danger btn-petit" type="button" (click)="supprimer(m)">Supprimer</button>
          </li>
          @if (duplication()?.id === m.id) {
            <li class="carte creation" aria-label="Dupliquer la messe">
              <div>
                <label for="dup-titre">Titre de la copie</label>
                <input #dt id="dup-titre" [value]="duplication()!.titre" />
              </div>
              <div>
                <label for="dup-date">Date</label>
                <input #dd id="dup-date" type="date" [value]="duplication()!.date" />
              </div>
              <button class="btn btn-primaire" type="button" (click)="dupliquer(m, dt.value, dd.value)" [disabled]="occupe()">Créer la copie</button>
              <button class="btn" type="button" (click)="duplication.set(null)">Annuler</button>
              <p class="aide">Copie les sections et les chants choisis. L'image, le préambule et les brouillons ne sont pas repris.</p>
            </li>
          }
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
  protected readonly selection = signal<ReadonlySet<number>>(new Set());
  protected readonly toutCoche = computed(() => this.messes().length > 0 && this.messes().every((m) => this.selection().has(m.id)));
  protected readonly duplication = signal<{ id: number; titre: string; date: string } | null>(null);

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

  protected ouvrirDuplication(m: MesseResume) {
    this.duplication.set({ id: m.id, titre: m.titre, date: ajouterJours(m.date_messe, 7) });
  }

  protected async dupliquer(m: MesseResume, titre: string, date: string) {
    if (!titre.trim() || !date) return;
    this.occupe.set(true);
    try {
      const copie = await this.api.dupliquerMesse(m.id, { titre: titre.trim(), date_messe: date });
      this.duplication.set(null);
      await this.router.navigate(['/messes', copie.id]);
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }

  protected basculer(id: number) {
    const n = new Set(this.selection());
    if (!n.delete(id)) n.add(id);
    this.selection.set(n);
  }

  protected toutSelectionner(coche: boolean) {
    this.selection.set(coche ? new Set(this.messes().map((m) => m.id)) : new Set());
  }

  protected async genererTableau() {
    const messes = this.messes().filter((m) => this.selection().has(m.id));
    if (!messes.length) return;
    this.occupe.set(true);
    try {
      const blob = await this.api.telechargerTableauMensuel(messes.map((m) => m.id));
      const mois = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
      const d = messes.map((m) => m.date_messe).sort()[0]!;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Grille ${mois[Number(d.slice(5, 7)) - 1]!.toLowerCase()} ${d.slice(0, 4)}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }

  protected supprimerSelection() {
    const ids = [...this.selection()];
    return this.supprimerLot({ ids }, `Supprimer définitivement les ${ids.length} messe(s) sélectionnée(s) ?`);
  }

  protected supprimerToutes() {
    return this.supprimerLot({ tous: true }, `Supprimer définitivement TOUTES les messes (${this.messes().length}) ?`);
  }

  private async supprimerLot(opts: { ids?: number[]; tous?: boolean }, question: string) {
    if (!confirm(question + '\nLes brouillons et PDF générés seront supprimés aussi. Cette action est irréversible.')) return;
    try {
      await this.api.supprimerMessesEnLot(opts);
      this.selection.set(new Set());
      await this.recharger();
    } catch (e) {
      this.erreur.set((e as Error).message);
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

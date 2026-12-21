import { Component, OnDestroy, OnInit, input, output, signal, inject } from '@angular/core';
import { ApiService } from '../api.service';
import { ChantResume } from '../models';

/** Recherche d'un chant de la bibliothèque. Sans saisie : propose d'abord les chants habituels de la section. */
@Component({
  selector: 'app-chant-selecteur',
  template: `
    <div class="selecteur">
      <div class="selecteur-tete">
        <input
          #champ
          type="search"
          placeholder="Rechercher un chant (titre ou auteur)…"
          aria-label="Rechercher un chant"
          (input)="saisie(champ.value)"
          (keydown.escape)="ferme.emit()"
        />
        <button type="button" class="btn" (click)="ferme.emit()">Annuler</button>
      </div>

      @if (erreur()) {
        <p class="aucun" role="alert">{{ erreur() }}</p>
      } @else if (chargement()) {
        <p class="aucun">Recherche…</p>
      } @else {
        @if (!requete() && habituels().length) {
          <h3>Habituels pour cette section</h3>
          <ul class="resultats">
            @for (c of habituels(); track c.id) {
              <li>
                <button type="button" (click)="choisi.emit(c)">{{ c.titre }} @if (c.auteur) { <span class="auteur">— {{ c.auteur }}</span> }</button>
              </li>
            }
          </ul>
        }
        <h3>{{ requete() ? 'Résultats' : 'Tous les chants' }}</h3>
        @if (resultats().length) {
          <ul class="resultats">
            @for (c of resultats(); track c.id) {
              <li>
                <button type="button" (click)="choisi.emit(c)">{{ c.titre }} @if (c.auteur) { <span class="auteur">— {{ c.auteur }}</span> }</button>
              </li>
            }
          </ul>
        } @else {
          <p class="aucun">{{ requete() ? 'Aucun chant ne correspond.' : 'La bibliothèque est vide.' }}</p>
        }
      }
    </div>
  `,
})
export class ChantSelecteur implements OnInit, OnDestroy {
  private api = inject(ApiService);

  /** Identifiant de la section du modèle (pour proposer les chants habituels). */
  readonly sectionModeleId = input<number | null>(null);
  readonly choisi = output<ChantResume>();
  readonly ferme = output<void>();

  protected readonly requete = signal('');
  protected readonly habituels = signal<ChantResume[]>([]);
  protected readonly resultats = signal<ChantResume[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal('');
  private minuteur: ReturnType<typeof setTimeout> | undefined;
  private numeroRecherche = 0;

  async ngOnInit() {
    const section = this.sectionModeleId();
    if (section) {
      try {
        this.habituels.set(await this.api.chercherChants({ section, limite: 50 }));
      } catch {
        /* les habituels sont un confort : on continue sans */
      }
    }
    await this.chercher('');
  }

  ngOnDestroy() {
    clearTimeout(this.minuteur);
  }

  protected saisie(valeur: string) {
    this.requete.set(valeur.trim());
    this.chargement.set(true); // masque l'ancienne liste pendant le délai de recherche
    clearTimeout(this.minuteur);
    this.minuteur = setTimeout(() => this.chercher(valeur.trim()), 250);
  }

  private async chercher(q: string) {
    const numero = ++this.numeroRecherche;
    this.chargement.set(true);
    try {
      const r = await this.api.chercherChants({ q, limite: 100 });
      if (numero !== this.numeroRecherche) return; // une recherche plus récente est en cours
      this.resultats.set(r);
      this.erreur.set('');
    } catch (e) {
      if (numero === this.numeroRecherche) this.erreur.set((e as Error).message);
    } finally {
      if (numero === this.numeroRecherche) this.chargement.set(false);
    }
  }
}

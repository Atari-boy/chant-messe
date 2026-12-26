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
    @if (operation()) {
      <p class="occupation" role="status">{{ operation() }} Vous pouvez changer de page (mais ne fermez pas l'onglet) : l'opération continue en arrière-plan.</p>
    }
    @if (info()) {
      <p class="alerte" role="status">{{ info() }}</p>
    }

    <details class="carte sauvegarde" [open]="!!restauration()">
      <summary>Sauvegarde de sécurité</summary>
      <p class="aide">Enregistre vos chants dans un fichier sur votre ordinateur (à conserver ailleurs que sur ce serveur), ou les restaure depuis un tel fichier.</p>
      <div class="barre-selection">
        <button class="btn btn-petit" type="button" (click)="sauvegarder(true)" [disabled]="occupe()">Sauvegarder toute la bibliothèque</button>
        <button class="btn btn-petit" type="button" (click)="sauvegarder(false)" [disabled]="occupe() || selection().size === 0">Sauvegarder la sélection ({{ selection().size }})</button>
        <button class="btn btn-petit" type="button" (click)="fichierRestauration.click()" [disabled]="occupe()">Restaurer une sauvegarde…</button>
        <input #fichierRestauration type="file" accept=".json,application/json" hidden (change)="choisirSauvegarde($any($event.target))" />
      </div>
      @if (restauration(); as r) {
        <fieldset class="restauration">
          <legend>Restaurer « {{ r.nom }} » ({{ r.nombre }} chant(s))</legend>
          <label class="case-selection"><input type="radio" name="mode-restauration" [checked]="r.mode === 'fusion'" (change)="modeRestauration('fusion')" />
            Ajouter à ma bibliothèque (recommandé) : les chants existants sont conservés, ceux de même titre ne sont pas recréés.</label>
          <label class="case-selection"><input type="radio" name="mode-restauration" [checked]="r.mode === 'remplacement'" (change)="modeRestauration('remplacement')" />
            Remplacer ma bibliothèque : tous mes chants actuels sont supprimés puis remplacés par ceux de la sauvegarde.</label>
          <div class="barre-selection">
            <button class="btn btn-primaire btn-petit" type="button" (click)="restaurer()" [disabled]="occupe()">Restaurer</button>
            <button class="btn btn-petit" type="button" (click)="restauration.set(null)">Annuler</button>
          </div>
        </fieldset>
      }
    </details>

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
            <button class="btn btn-petit" type="button" (click)="dupliquer(c)" [disabled]="occupe()" [attr.aria-label]="'Dupliquer ' + c.titre">Dupliquer</button>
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
  protected readonly info = signal('');
  protected readonly occupe = signal(false);
  protected readonly operation = signal('');
  protected readonly restauration = signal<{ nom: string; nombre: number; contenu: unknown; mode: 'fusion' | 'remplacement' } | null>(null);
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

  protected async dupliquer(c: ChantResume) {
    this.occupe.set(true);
    try {
      const copie = await this.api.dupliquerChant(c.id);
      this.info.set(`Copie créée : « ${copie.titre} ».`);
      await this.charger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }

  protected async sauvegarder(tous: boolean) {
    this.occupe.set(true);
    this.info.set('');
    this.operation.set('Sauvegarde en cours…');
    try {
      const blob = await this.api.sauvegarderChants(tous ? { tous: true } : { ids: [...this.selection()] });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Sauvegarde chants ${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      this.info.set('Sauvegarde terminée : le fichier a été téléchargé (vérifiez votre dossier Téléchargements).');
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.operation.set('');
      this.occupe.set(false);
    }
  }

  protected async choisirSauvegarde(input: HTMLInputElement) {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const contenu = JSON.parse(await f.text()) as { format?: string; chants?: unknown[] };
      if (contenu.format !== 'chants-messe-sauvegarde' || !Array.isArray(contenu.chants)) throw new Error('format');
      this.erreur.set('');
      this.restauration.set({ nom: f.name, nombre: contenu.chants.length, contenu, mode: 'fusion' });
    } catch {
      this.restauration.set(null);
      this.erreur.set("Ce fichier n'est pas une sauvegarde de chants de cette application.");
    }
  }

  protected modeRestauration(mode: 'fusion' | 'remplacement') {
    this.restauration.update((r) => r && { ...r, mode });
  }

  protected async restaurer() {
    const r = this.restauration();
    if (!r) return;
    if (
      r.mode === 'remplacement' &&
      !confirm(
        'Remplacer la bibliothèque ?\n\nTOUS vos chants actuels seront supprimés (les sections de messes qui les utilisent seront vidées) puis remplacés par ceux de la sauvegarde.\nPensez à faire d\'abord une sauvegarde de la bibliothèque actuelle.',
      )
    )
      return;
    this.occupe.set(true);
    this.operation.set('Restauration en cours…');
    try {
      const res = await this.api.restaurerChants(r.mode, r.contenu);
      this.restauration.set(null);
      this.info.set(
        r.mode === 'fusion'
          ? `${res.ajoutes} chant(s) ajouté(s), ${res.ignores.length} déjà présent(s) et ignoré(s).`
          : `Bibliothèque remplacée : ${res.supprimes} chant(s) supprimé(s), ${res.ajoutes} restauré(s).`,
      );
      await this.charger();
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.operation.set('');
      this.occupe.set(false);
    }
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

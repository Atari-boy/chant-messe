import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { ChantResume, MesseResume } from '../models';
import { ChantSelecteur } from '../shared/chant-selecteur';
import { dateLongue } from '../shared/dates';
import { Candidat, SEUIL_AUTO, TableauMensuel, candidats, casesDeLaMesse, nomMoisCourt } from '../shared/tableau';

interface LigneSection {
  section: string;
  nature: string;
  brut: string;
  note: string | null;
  mode: 'vide' | 'texte' | 'chant';
  chantId: number | null;
  chantTitre: string;
  texte: string;
  couplets: string;
  suggestions: Candidat[];
  recherche: boolean;
  /** Fond musical : rien à afficher sur les diapositives. */
  sansDia: boolean;
}

interface CarteMesse {
  n: number;
  source: string;
  retenue: boolean;
  date: string;
  titre: string;
  lignes: LigneSection[];
  creee: boolean;
  existante: string | null;
}

@Component({
  selector: 'app-tableau-import',
  imports: [RouterLink, ChantSelecteur],
  template: `
    <p class="fil"><a routerLink="/messes">← Messes</a></p>
    <h1>Importer un tableau mensuel</h1>
    <p class="aide">
      Choisissez un ou plusieurs tableaux (PDF) : une messe par ligne est proposée, avec ses chants rapprochés de la bibliothèque.
      Rien n'est créé avant votre validation. Joignez ensemble les tableaux qui se renvoient l'un à l'autre
      (« IDEM FEVRIER », « Voir le commun de Janvier »).
    </p>

    <div class="carte choix-fichiers">
      <label class="btn">
        Choisir des tableaux (PDF)
        <input type="file" accept="application/pdf,.pdf" multiple hidden (change)="choisir($any($event.target))" />
      </label>
      @if (analyse()) {
        <span role="status">Lecture en cours…</span>
      }
    </div>

    @if (erreur()) {
      <p class="alerte alerte-erreur" role="alert">{{ erreur() }}</p>
    }
    @for (a of avertissements(); track $index) {
      <p class="alerte avertissement">{{ a }}</p>
    }

    @if (cartes().length) {
      <div class="barre-outils">
        <p class="compteur" role="status">{{ cartes().length }} messe(s) détectée(s), {{ aCreer().length }} à créer.</p>
        <button class="btn btn-primaire" type="button" [disabled]="enCours() || aCreer().length === 0 || !pret()" (click)="creer()">
          Créer {{ aCreer().length }} messe(s)
        </button>
      </div>
      @if (!pret()) {
        <p class="alerte avertissement">Renseignez la date et le titre des messes cochées.</p>
      }
      @if (bilan().length) {
        <div class="alerte" role="status">
          <strong>Messes créées :</strong>
          <ul>
            @for (b of bilan(); track b.id) {
              <li>
                <a [routerLink]="['/messes', b.id]">{{ b.titre }}</a> ({{ b.date_messe }})
                @if (b.non_placees.length) {
                  — sections absentes du canevas : {{ b.non_placees.join(', ') }}
                }
              </li>
            }
          </ul>
        </div>
      }

      @for (c of cartes(); track c.n) {
        <section class="carte" [class.ligne-ok]="c.creee">
          <div class="entete-import">
            <input type="checkbox" [checked]="c.retenue" [disabled]="c.creee" (change)="cocher(c, $any($event.target).checked)" [attr.aria-label]="'Créer ' + c.titre" />
            <input class="titre-import" type="text" [value]="c.titre" [disabled]="c.creee" (input)="c.titre = $any($event.target).value; maj()" [attr.aria-label]="'Titre de la messe ' + c.titre" />
            <input type="date" [value]="c.date" [disabled]="c.creee" (input)="c.date = $any($event.target).value; maj()" [class.date-manquante]="!c.date" [attr.aria-label]="'Date de ' + c.titre" />
            @if (c.creee) {
              <span class="pastille">Créée</span>
            }
          </div>
          @if (c.existante) {
            <p class="alerte avertissement">Une messe existe déjà à cette date : « {{ c.existante }} ».</p>
          }
          <table class="grille-import">
            <thead>
              <tr><th>Section</th><th>Dans le tableau</th><th>Dans la messe</th><th>Couplets</th></tr>
            </thead>
            <tbody>
              @for (l of c.lignes; track l.section) {
                <tr [class.a-verifier]="l.nature === 'a_preciser' || (l.nature === 'chant' && l.mode === 'vide')">
                  <th scope="row">{{ l.section }}</th>
                  <td>
                    {{ l.brut || '—' }}
                    @if (l.note) {
                      <span class="note">({{ l.note }})</span>
                    }
                  </td>
                  <td>
                    @if (l.recherche) {
                      <app-chant-selecteur (choisi)="choisirChant(l, $event)" (ferme)="l.recherche = false; maj()" />
                    } @else {
                      <select [attr.aria-label]="'Choix pour ' + l.section + ' — ' + c.titre" (change)="choix(l, $any($event.target).value)" [disabled]="c.creee">
                        <option value="vide" [selected]="valeurSelect(l) === 'vide'">— laisser vide —</option>
                        @if (l.chantId && !l.suggestions.some(s => s.id === l.chantId)) {
                          <option [value]="'chant:' + l.chantId" [selected]="valeurSelect(l) === 'chant:' + l.chantId">♪ {{ l.chantTitre }}</option>
                        }
                        @for (s of l.suggestions; track s.id) {
                          <option [value]="'chant:' + s.id" [selected]="valeurSelect(l) === 'chant:' + s.id">♪ {{ s.titre }} ({{ pourcent(s.score) }} %)</option>
                        }
                        <option value="autre">Chercher un autre chant…</option>
                        <option value="texte" [selected]="valeurSelect(l) === 'texte'">Texte libre</option>
                      </select>
                      @if (l.mode === 'texte') {
                        <textarea rows="2" [value]="l.texte" [disabled]="c.creee" (input)="l.texte = $any($event.target).value" [attr.aria-label]="'Texte de ' + l.section"></textarea>
                      }
                    }
                  </td>
                  <td>
                    @if (l.mode === 'chant') {
                      <input class="couplets" type="text" [value]="l.couplets" [disabled]="c.creee" placeholder="tous" (input)="l.couplets = $any($event.target).value" [attr.aria-label]="'Couplets de ' + l.section" />
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      }
    }
  `,
  styles: `
    .choix-fichiers { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center; }
    .entete-import { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .titre-import { flex: 1; min-width: 14rem; }
    .ligne-ok { opacity: 0.6; }
    .date-manquante { outline: 2px solid #c0392b; }
    .grille-import { width: 100%; border-collapse: collapse; margin-top: 0.5rem; }
    .grille-import th, .grille-import td { text-align: left; vertical-align: top; padding: 0.25rem 0.5rem; border-bottom: 1px solid #ddd; }
    .a-verifier { background: #fff6e0; }
    .note { color: #8a5a00; font-size: 0.85rem; }
    .couplets { width: 5rem; }
    .avertissement { background: #fff6e0; border-color: #e0b04a; }
    textarea { width: 100%; }
  `,
})
export class TableauImport implements OnInit {
  private api = inject(ApiService);

  protected readonly cartes = signal<CarteMesse[]>([]);
  protected readonly avertissements = signal<string[]>([]);
  protected readonly erreur = signal('');
  protected readonly analyse = signal(false);
  protected readonly enCours = signal(false);
  protected readonly bilan = signal<{ id: number; titre: string; date_messe: string; non_placees: string[] }[]>([]);
  private chants: ChantResume[] = [];
  private messes: MesseResume[] = [];
  private compteur = 0;
  protected readonly dateLongue = dateLongue;

  async ngOnInit() {
    try {
      [this.chants, this.messes] = await Promise.all([this.api.chercherChants({ limite: 1000 }), this.api.listerMesses()]);
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  protected maj() {
    this.cartes.update((c) => [...c]);
  }

  protected aCreer() {
    return this.cartes().filter((c) => c.retenue && !c.creee);
  }

  protected pret() {
    return this.aCreer().every((c) => c.date && c.titre.trim());
  }

  protected pourcent(s: number) {
    return Math.round(s * 100);
  }

  protected cocher(c: CarteMesse, v: boolean) {
    c.retenue = v;
    this.maj();
  }

  protected valeurSelect(l: LigneSection) {
    return l.mode === 'chant' && l.chantId ? `chant:${l.chantId}` : l.mode;
  }

  protected choix(l: LigneSection, v: string) {
    if (v === 'autre') l.recherche = true;
    else if (v.startsWith('chant:')) {
      l.mode = 'chant';
      l.chantId = Number(v.slice(6));
      l.chantTitre = this.chants.find((c) => c.id === l.chantId)?.titre ?? l.chantTitre;
    } else l.mode = v as 'vide' | 'texte';
    this.maj();
  }

  protected choisirChant(l: LigneSection, c: ChantResume) {
    l.mode = 'chant';
    l.chantId = c.id;
    l.chantTitre = c.titre;
    l.recherche = false;
    this.maj();
  }

  protected async choisir(input: HTMLInputElement) {
    const fichiers = Array.from(input.files ?? []);
    input.value = '';
    if (!fichiers.length) return;
    this.analyse.set(true);
    this.erreur.set('');
    this.bilan.set([]);
    const tables: TableauMensuel[] = [];
    const avert: string[] = [];
    for (const f of fichiers) {
      try {
        const t = await this.api.analyserTableau(f);
        t.fichier = f.name;
        for (const a of t.avertissements) avert.push(`${f.name} : ${a}`);
        tables.push(t);
      } catch (e) {
        avert.push(`${f.name} : ${(e as Error).message}`);
      }
    }
    tables.sort((a, b) => (a.annee ?? 0) * 12 + (a.mois ?? 0) - ((b.annee ?? 0) * 12 + (b.mois ?? 0)));
    const cartes: CarteMesse[] = [];
    for (const t of tables) {
      for (const m of t.messes) cartes.push(this.carte(t, m, tables));
    }
    this.avertissements.set(avert);
    this.cartes.set(cartes);
    this.analyse.set(false);
  }

  private carte(t: TableauMensuel, m: TableauMensuel['messes'][number], tables: TableauMensuel[]): CarteMesse {
    const lignes = casesDeLaMesse(t, m, tables).map<LigneSection>((c) => {
      const suggestions = c.nature === 'chant' ? candidats(c.texte, this.chants) : [];
      const auto = suggestions[0] && suggestions[0].score >= SEUIL_AUTO ? suggestions[0] : null;
      const mode = auto ? 'chant' : c.nature === 'texte' ? 'texte' : 'vide';
      return {
        section: c.section,
        nature: c.nature,
        brut: c.texte,
        note: c.note ? (c.idem_mois && !c.note.startsWith('repris') ? `${c.note}` : c.note) : null,
        mode,
        chantId: auto?.id ?? null,
        chantTitre: auto?.titre ?? '',
        texte: c.nature === 'texte' ? c.texte : '',
        couplets: c.couplets ?? '',
        suggestions,
        recherche: false,
        sansDia: /fond musical/.test(c.note ?? ''),
      };
    });
    const date = m.date ?? '';
    const existante = date ? (this.messes.find((x) => x.date_messe.slice(0, 10) === date)?.titre ?? null) : null;
    const vide = lignes.every((l) => l.mode === 'vide');
    return { n: ++this.compteur, source: t.fichier ?? '', retenue: !vide, date, titre: m.titre, lignes, creee: false, existante };
  }

  protected async creer() {
    this.enCours.set(true);
    this.erreur.set('');
    const aFaire = this.aCreer();
    try {
      const crees = await this.api.creerMessesLot({
        messes: aFaire.map((c) => ({
          titre: c.titre.trim(),
          date_messe: c.date,
          sections: c.lignes
            .filter((l) => (l.mode === 'chant' && l.chantId) || (l.mode === 'texte' && l.texte.trim()))
            .map((l) =>
              l.mode === 'chant'
                ? { nom: l.section, chant_id: l.chantId, couplets: l.couplets.trim() || null, ...(l.sansDia ? { afficher_diapos: false } : {}) }
                : { nom: l.section, texte_libre: l.texte },
            ),
        })),
      });
      for (const c of aFaire) c.creee = true;
      this.bilan.set(crees);
      this.maj();
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.enCours.set(false);
    }
  }
}

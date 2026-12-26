import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { SectionModele } from '../models';
import { lignesDepuisDocx } from '../shared/docx';
import { ChantImporte, analyserFichierChant, construireJournal, cleTitre, fusionnerDoublons, idsSections } from '../shared/import-chants';
import { OperationsService } from '../shared/operations';
import { libelle } from '../shared/chant-collage';

interface Ligne {
  n: number;
  chant: ChantImporte;
  titre: string;
  retenu: boolean;
  etat: 'a-faire' | 'ok' | 'erreur';
  message: string;
}

@Component({
  selector: 'app-chants-import',
  imports: [RouterLink],
  template: `
    <h1>Importer des chants</h1>
    <p class="aide">
      Choisissez des documents Word (.docx) ou un dossier entier : le nom du dossier (« 7-offertoire »…) donne la section habituelle, et les
      étiquettes « refrain », « couplet 2 »… donnent les parties. Rien n'est enregistré avant votre validation.
    </p>

    <div class="carte choix-fichiers">
      <label class="btn">
        Choisir des fichiers .docx
        <input type="file" accept=".docx" multiple hidden (change)="choisir($any($event.target))" />
      </label>
      <label class="btn">
        Choisir un dossier
        <input type="file" webkitdirectory hidden (change)="choisir($any($event.target))" />
      </label>
      <a class="btn" routerLink="/chants" style="text-decoration:none;color:inherit">Retour à la bibliothèque</a>
    </div>

    @if (erreur()) {
      <p class="alerte alerte-erreur" role="alert">{{ erreur() }}</p>
    }
    @if (analyse()) {
      <p class="compteur" role="status">Analyse en cours…</p>
    }
    @if (ignores().length) {
      <details class="carte">
        <summary>{{ ignores().length }} fichier(s) ignoré(s)</summary>
        <ul>
          @for (i of ignores(); track $index) {
            <li>{{ i }}</li>
          }
        </ul>
      </details>
    }

    @if (lignes().length) {
      <div class="barre-outils">
        <p class="compteur" role="status">
          {{ lignes().length }} chant(s) détecté(s), {{ aImporter().length }} à importer.
        </p>
        <button class="btn btn-petit" type="button" (click)="tout(true)">Tout cocher</button>
        <button class="btn btn-petit" type="button" (click)="tout(false)">Tout décocher</button>
        <button class="btn" type="button" (click)="journal()">Télécharger le journal (.txt)</button>
        <button class="btn btn-primaire" type="button" (click)="importer()" [disabled]="enCours() || aImporter().length === 0">
          Importer {{ aImporter().length }} chant(s)
        </button>
        @if (enCours()) {
          <span class="occupation" role="status">Importation en cours : {{ progres() }}. Vous pouvez changer de page (mais ne fermez pas l'onglet) : l'importation continue en arrière-plan.</span>
          <button class="btn btn-danger" type="button" (click)="annuler()" [disabled]="annulation()">Annuler l'importation</button>
        }
      </div>

      @if (bilan()) {
        <p class="alerte" role="status">{{ bilan() }}</p>
      }

      <ul class="liste-messes">
        @for (l of lignes(); track l.n) {
          <li class="carte ligne-import" [class.ligne-ok]="l.etat === 'ok'">
            <div class="entete-import">
              <input type="checkbox" [checked]="l.retenu" [disabled]="!importable(l) || l.etat === 'ok'" (change)="cocher(l, $any($event.target).checked)" [attr.aria-label]="'Importer ' + l.titre" />
              <input class="titre-import" type="text" [value]="l.titre" (input)="titrer(l, $any($event.target).value)" [attr.aria-label]="'Titre de ' + l.titre" [disabled]="l.etat === 'ok'" />
              @if (l.etat === 'ok') {
                <span class="pastille">Importé</span>
              } @else if (existe(l)) {
                <span class="pastille">Déjà dans la bibliothèque</span>
              }
              @for (s of l.chant.sections; track s) {
                <span class="pastille">{{ s }}</span>
              }
            </div>
            <div class="resume-import">{{ resume(l) }}</div>
            @for (a of l.chant.avertissements; track $index) {
              <p class="alerte avertissement">{{ a }}</p>
            }
            @if (l.etat === 'erreur') {
              <p class="alerte alerte-erreur" role="alert">{{ l.message }}</p>
            }
            <details>
              <summary>Paroles et fichier(s) source</summary>
              @for (p of l.chant.parties; track p.cle) {
                <p><strong>{{ nom(p.cle) }}</strong></p>
                <pre class="paroles">{{ p.texte }}</pre>
              }
              <p class="sources">{{ l.chant.sources.join(' · ') }}</p>
            </details>
          </li>
        }
      </ul>
    }
  `,
  styles: `
    .choix-fichiers { display: flex; gap: 0.75rem; flex-wrap: wrap; align-items: center; }
    .ligne-import { display: block; }
    .ligne-ok { opacity: 0.6; }
    .entete-import { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
    .titre-import { flex: 1; min-width: 14rem; }
    .resume-import { color: #555; font-size: 0.9rem; margin: 0.25rem 0; }
    .avertissement { background: #fff6e0; border-color: #e0b04a; margin: 0.25rem 0; padding: 0.25rem 0.5rem; }
    .paroles { white-space: pre-wrap; font-family: inherit; margin: 0 0 0.5rem; }
    .sources { color: #666; font-size: 0.8rem; word-break: break-all; }
  `,
})
export class ChantsImport implements OnInit {
  private api = inject(ApiService);

  protected readonly lignes = signal<Ligne[]>([]);
  protected readonly ignores = signal<string[]>([]);
  protected readonly erreur = signal('');
  protected readonly analyse = signal(false);
  protected readonly enCours = signal(false);
  protected readonly annulation = signal(false);
  protected readonly progres = signal('');
  private readonly operations = inject(OperationsService);
  protected readonly bilan = signal('');
  private modeles: SectionModele[] = [];
  private readonly titresExistants = signal<Set<string>>(new Set());
  protected readonly nom = libelle;
  private compteur = 0;

  protected readonly aImporter = computed(() => this.lignes().filter((l) => l.retenu && l.etat !== 'ok' && this.importable(l)));

  async ngOnInit() {
    try {
      this.modeles = await this.api.sectionsModele();
      const existants = await this.api.chercherChants({ limite: 1000 });
      this.titresExistants.set(new Set(existants.map((c) => cleTitre(c.titre))));
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  protected importable(l: Ligne) {
    return l.chant.parties.length > 0 && l.titre.trim() !== '';
  }

  protected existe(l: Ligne) {
    return this.titresExistants().has(cleTitre(l.titre));
  }

  protected resume(l: Ligne) {
    const c = l.chant;
    if (!c.parties.length) return 'Aucune parole détectée.';
    const parties = c.parties.map((p) => libelle(p.cle)).join(', ');
    return `${parties} — ordre de chant : ${c.sequence.map(libelle).join(' › ')}`;
  }

  protected async choisir(input: HTMLInputElement) {
    const fichiers = Array.from(input.files ?? []);
    input.value = '';
    if (!fichiers.length) return;
    this.analyse.set(true);
    this.bilan.set('');
    this.erreur.set('');
    const ignores: string[] = [];
    const lus: ChantImporte[] = [];
    for (const f of fichiers) {
      const chemin = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      if (!/\.docx$/i.test(f.name)) {
        ignores.push(`${chemin} — pas un document Word (.docx)`);
        continue;
      }
      if (f.name.startsWith('~$')) continue; // fichier temporaire de Word
      if (/ne pas utiliser/i.test(f.name)) {
        ignores.push(`${chemin} — marqué « ne pas utiliser »`);
        continue;
      }
      try {
        const c = analyserFichierChant(chemin, lignesDepuisDocx(await f.arrayBuffer()));
        if (/pas de dia/i.test(f.name)) c.avertissements.push('Fond musical (« pas de dia ») : chant créé avec le texte « FM ».');
        lus.push(c);
      } catch (e) {
        ignores.push(`${chemin} — ${(e as Error).message}`);
      }
    }
    const nouvelles = fusionnerDoublons(lus).map<Ligne>((chant) => ({
      n: ++this.compteur,
      chant,
      titre: chant.titre,
      retenu: chant.parties.length > 0,
      etat: 'a-faire',
      message: '',
    }));
    // un chant déjà en bibliothèque n'est pas coché d'office
    for (const l of nouvelles) if (this.existe(l)) l.retenu = false;
    this.lignes.set(nouvelles);
    this.ignores.set(ignores);
    this.analyse.set(false);
  }

  private maj(l: Ligne, p: Partial<Ligne>) {
    this.lignes.update((ls) => ls.map((x) => (x.n === l.n ? { ...x, ...p } : x)));
  }

  protected cocher(l: Ligne, v: boolean) {
    this.maj(l, { retenu: v });
  }

  protected titrer(l: Ligne, titre: string) {
    this.maj(l, { titre });
  }

  protected tout(v: boolean) {
    this.lignes.update((ls) => ls.map((l) => (l.etat === 'ok' ? l : { ...l, retenu: v && this.importable(l) })));
  }

  protected journal() {
    const texte = construireJournal(
      this.lignes().map((l) => ({ titre: l.titre, chant: l.chant, etat: l.etat, retenu: l.retenu, existe: this.existe(l) && l.etat !== 'ok', message: l.message })),
      this.ignores(),
      new Date(),
    );
    const url = URL.createObjectURL(new Blob([texte], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `journal-import-chants-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** Demande l'annulation ; elle est effective après le chant en cours de création. */
  protected annuler() {
    if (!confirm("Annuler l'importation en cours ?\n\nL'importation en cours n'est PAS sauvegardée : les chants déjà créés pendant cette importation seront supprimés et il faudra recommencer l'importation depuis le début.")) return;
    this.annulation.set(true);
  }

  protected async importer() {
    this.enCours.set(true);
    this.annulation.set(false);
    this.bilan.set('');
    let ok = 0;
    let ko = 0;
    const crees: { ligne: Ligne; id: number }[] = [];
    const total = this.aImporter().length;
    this.progres.set(`0 / ${total}`);
    const op = this.operations.demarrer('Importation de chants');
    const avancer = (t: string) => {
      this.progres.set(t);
      op.maj(t);
    };
    for (const l of this.aImporter()) {
      if (this.annulation()) break;
      avancer(`${ok + ko + 1} / ${total}`);
      try {
        const cree = await this.api.creerChant({
          titre: l.titre.trim(),
          auteur: null,
          notes: l.chant.avertissements.length ? 'Import — à vérifier :\n' + l.chant.avertissements.map((a) => `- ${a}`).join('\n') : null,
          url_ecoute: null,
          url_partition: null,
          parties: l.chant.parties,
          sequence: l.chant.sequence,
          sections_habituelles: idsSections(l.chant.sections, this.modeles),
          importe: true,
          a_verifier: l.chant.avertissements.length > 0,
        });
        if (cree.id != null) crees.push({ ligne: l, id: cree.id });
        this.titresExistants.update((s) => new Set(s).add(cleTitre(l.titre)));
        this.maj(l, { etat: 'ok', retenu: false, message: '' });
        ok++;
      } catch (e) {
        this.maj(l, { etat: 'erreur', message: (e as Error).message });
        ko++;
      }
    }
    if (this.annulation()) {
      try {
        if (crees.length) await this.api.supprimerChantsEnLot({ ids: crees.map((c) => c.id), force: true });
        const cles = new Set(crees.map((c) => cleTitre(c.ligne.titre)));
        this.titresExistants.update((s) => new Set([...s].filter((t) => !cles.has(t))));
        for (const c of crees) this.maj(c.ligne, { etat: 'a-faire', retenu: true, message: '' });
        this.bilan.set(`Importation annulée : rien n'a été conservé (${crees.length} chant(s)\u00a0créé(s) puis supprimé(s)). Relancez l'importation pour recommencer.`);
        op.fin("Importation de chants annulée : rien n'a été conservé.", true);
      } catch (e) {
        this.bilan.set(`Importation annulée, mais la suppression des chants déjà créés a échoué (${(e as Error).message}). Vérifiez la liste des chants (filtre « Importés »).`);
        op.echec((e as Error).message);
      }
      this.annulation.set(false);
      this.enCours.set(false);
      return;
    }
    const bilan = `${ok} chant(s) importé(s)${ko ? `, ${ko} en erreur (voir ci-dessous)` : ''}.`;
    this.bilan.set(bilan);
    this.enCours.set(false);
    op.fin(`Importation de chants terminée : ${bilan}`, true);
  }
}

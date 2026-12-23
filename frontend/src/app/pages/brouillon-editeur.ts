import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../api.service';
import { nomPdfDiapos, nomPdfFeuille } from '../shared/dates';
import { BlocFeuille, DiapoBrouillon, TypeDocument } from '../models';

/** Élément éditable : un bloc de feuille ou une diapositive (même écran pour les deux documents). */
interface Element {
  cle: number;
  style: 'titre' | 'bloc';
  etiquette: string;
  texte: string;
  separateur: 'simple' | 'double';
  type: 'image' | 'vide' | 'texte' | 'pdf';
  pdfId?: number;
  pdfNom?: string;
  pdfPages?: number;
}

@Component({
  selector: 'app-brouillon-editeur',
  imports: [RouterLink],
  templateUrl: './brouillon-editeur.html',
})
export class BrouillonEditeur implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private prochaineCle = 1;

  protected readonly id = Number(this.route.snapshot.paramMap.get('id'));
  protected readonly type: TypeDocument = this.route.snapshot.paramMap.get('type') === 'diapos' ? 'diapos' : 'feuille';
  protected readonly estFeuille = this.type === 'feuille';

  protected readonly elements = signal<Element[]>([]);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal('');
  protected readonly etat = signal('');
  protected readonly modifie = signal(false);
  protected readonly occupe = signal(false);
  private readonly nomFichier = signal('');

  protected readonly problemes = computed(() => {
    const els = this.elements();
    const p: string[] = [];
    if (!els.length) p.push(this.estFeuille ? 'Il faut au moins un bloc.' : 'Il faut au moins une diapositive.');
    if (!this.estFeuille) {
      els.forEach((e, i) => {
        if (e.type === 'texte' && !e.texte.trim()) p.push(`La diapositive ${i + 1} est vide : mettez du texte ou choisissez « Diapositive vide ».`);
      });
    }
    return p;
  });

  @HostListener('window:beforeunload', ['$event'])
  protected avantFermeture(e: BeforeUnloadEvent) {
    if (this.modifie()) e.preventDefault();
  }

  async ngOnInit() {
    try {
      this.api.lireMesse(this.id).then(
        (m) => this.nomFichier.set(this.estFeuille ? nomPdfFeuille(m.titre, m.date_messe) : nomPdfDiapos(m.titre, m.date_messe)),
        () => undefined, // le nom par défaut suffit
      );
      if (this.estFeuille) {
        const { blocs } = await this.api.lireBrouillonFeuille(this.id);
        this.charger(blocs.map((b) => this.depuisBloc(b)));
      } else {
        const { diapos } = await this.api.lireBrouillonDiapos(this.id);
        this.charger(diapos.map((d) => this.depuisDiapo(d)));
      }
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.chargement.set(false);
    }
  }

  private depuisBloc(b: BlocFeuille): Element {
    return { cle: this.prochaineCle++, style: b.style, etiquette: b.etiquette ?? '', texte: b.texte, separateur: b.separateur ?? 'double', type: 'texte' };
  }
  private depuisDiapo(d: DiapoBrouillon): Element {
    return {
      cle: this.prochaineCle++,
      style: 'bloc',
      etiquette: '',
      texte: d.texte ?? '',
      separateur: 'double',
      type: d.type,
      pdfId: d.pdf_id ?? undefined,
      pdfNom: d.pdf_nom ?? undefined,
      pdfPages: d.pdf_nb_pages ?? undefined,
    };
  }
  private charger(els: Element[]) {
    this.elements.set(els);
    this.modifie.set(false);
  }

  private maj(fn: (els: Element[]) => Element[]) {
    this.elements.update(fn);
    this.modifie.set(true);
    this.etat.set('');
  }

  protected champ(cle: number, patch: Partial<Element>) {
    this.maj((els) => els.map((e) => (e.cle === cle ? { ...e, ...patch } : e)));
  }
  protected deplacer(i: number, delta: -1 | 1) {
    this.maj((els) => {
      const j = i + delta;
      if (j < 0 || j >= els.length) return els;
      const copie = [...els];
      [copie[i], copie[j]] = [copie[j]!, copie[i]!];
      return copie;
    });
  }
  protected retirer(i: number) {
    this.maj((els) => els.filter((_, k) => k !== i));
  }
  /** Insère un nouvel élément juste après la position i (i = -1 : au début). */
  protected inserer(i: number, genre: 'bloc' | 'texte' | 'vide') {
    const neuf: Element =
      genre === 'vide'
        ? { cle: this.prochaineCle++, style: 'bloc', etiquette: '', texte: '', separateur: 'double', type: 'vide' }
        : { cle: this.prochaineCle++, style: 'bloc', etiquette: '', texte: '', separateur: 'double', type: 'texte' };
    this.maj((els) => [...els.slice(0, i + 1), neuf, ...els.slice(i + 1)]);
  }

  protected typeDiapo(e: Element) {
    return e.type === 'image' ? 'Image + préambule' : e.type === 'vide' ? 'Diapositive vide' : e.type === 'pdf' ? 'PDF inséré' : 'Texte';
  }

  /** Envoie un PDF et l'insère comme diapositive(s) juste après la position i. */
  protected async ajouterPdf(i: number, evenement: Event) {
    const champ = evenement.target as HTMLInputElement;
    const fichier = champ.files?.[0];
    champ.value = ''; // permet de rechoisir le même fichier
    if (!fichier) return;
    if (fichier.size > 15 * 1024 * 1024) {
      this.erreur.set('Ce PDF dépasse 15 Mo : réduisez-le avant de l\'insérer.');
      return;
    }
    this.erreur.set('');
    this.occupe.set(true);
    try {
      const pdf = await this.api.envoyerPdf(this.id, fichier);
      const neuf: Element = {
        cle: this.prochaineCle++, style: 'bloc', etiquette: '', texte: '', separateur: 'double',
        type: 'pdf', pdfId: pdf.id, pdfNom: pdf.nom, pdfPages: pdf.nb_pages,
      };
      this.maj((els) => [...els.slice(0, i + 1), neuf, ...els.slice(i + 1)]);
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }

  protected async apercuPdf(e: Element) {
    if (!e.pdfId) return;
    try {
      const url = URL.createObjectURL(await this.api.lirePdfInsere(this.id, e.pdfId));
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      this.erreur.set((err as Error).message);
    }
  }

  protected async enregistrer(): Promise<boolean> {
    if (this.problemes().length) return false;
    this.occupe.set(true);
    this.erreur.set('');
    try {
      if (this.estFeuille) {
        const blocs: BlocFeuille[] = this.elements().map((e) => ({
          style: e.style,
          etiquette: e.etiquette.trim() || null,
          texte: e.texte,
          separateur: e.separateur,
        }));
        this.charger((await this.api.enregistrerBrouillonFeuille(this.id, blocs)).blocs.map((b) => this.depuisBloc(b)));
      } else {
        const diapos: DiapoBrouillon[] = this.elements().map((e) => ({
          type: e.type,
          texte: e.type === 'vide' || e.type === 'pdf' ? null : e.texte.trim() || null,
          ...(e.type === 'pdf' ? { pdf_id: e.pdfId } : {}),
        }));
        this.charger((await this.api.enregistrerBrouillonDiapos(this.id, diapos)).diapos.map((d) => this.depuisDiapo(d)));
      }
      this.etat.set('Enregistré ✓');
      return true;
    } catch (e) {
      this.erreur.set((e as Error).message);
      return false;
    } finally {
      this.occupe.set(false);
    }
  }

  protected async telecharger() {
    if (this.modifie() && !(await this.enregistrer())) return;
    this.occupe.set(true);
    try {
      const blob = await this.api.telechargerPdf(this.id, this.type);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.nomFichier() || (this.estFeuille ? 'feuille de chant' : 'diaporama')}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }
}

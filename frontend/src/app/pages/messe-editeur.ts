import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService, ErreurApi } from '../api.service';
import { ChantResume, Messe, ResultatGeneration, Section, SectionModele, SectionModif, TypeDocument } from '../models';
import { ChantSelecteur } from '../shared/chant-selecteur';
import { dateLongue, nomPdfDiapos, nomPdfFeuille } from '../shared/dates';
import { redimensionnerImage } from '../shared/image';

type Mode = 'chant' | 'texte';

@Component({
  selector: 'app-messe-editeur',
  imports: [CdkDropList, CdkDrag, CdkDragHandle, RouterLink, ChantSelecteur],
  templateUrl: './messe-editeur.html',
})
export class MesseEditeur implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private readonly id = Number(this.route.snapshot.paramMap.get('id'));

  protected readonly messe = signal<Messe | null>(null);
  protected readonly sections = signal<Section[]>([]);
  protected readonly modeles = signal<SectionModele[]>([]);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly chargement = signal(true);
  protected readonly erreur = signal('');
  protected readonly etat = signal('');
  protected readonly infoCanevas = signal('');
  protected readonly selecteurPour = signal<number | null>(null);
  protected readonly diapoOuvert = signal<ReadonlySet<number>>(new Set());
  protected readonly ajoutPerso = signal(false);
  protected readonly avertissements = signal<Record<TypeDocument, string[]>>({ feuille: [], diapos: [] });
  protected readonly occupe = signal<Record<TypeDocument, boolean>>({ feuille: false, diapos: false });
  private readonly modes = signal<Record<number, Mode>>({});
  private readonly modifieDepuis = signal(false);
  private urlImage: string | null = null;
  private minuteurEtat: ReturnType<typeof setTimeout> | undefined;

  protected readonly selecteurDiaposPour = signal<number | null>(null);
  protected readonly documents: { type: TypeDocument; titre: string; drapeau: 'a_brouillon_feuille' | 'a_brouillon_diapos' }[] = [
    { type: 'feuille', titre: 'Feuille de chant', drapeau: 'a_brouillon_feuille' },
    { type: 'diapos', titre: 'Diaporama', drapeau: 'a_brouillon_diapos' },
  ];
  protected readonly dateLongue = dateLongue;
  protected readonly nbIncomplets = computed(() => this.sections().filter((s) => this.estIncomplete(s)).length);
  protected readonly brouillonsPerimes = computed(() => {
    const m = this.messe();
    return !!m?.brouillons_le && this.modifieDepuis();
  });

  async ngOnInit() {
    try {
      const [messe, modeles] = await Promise.all([this.api.lireMesse(this.id), this.api.sectionsModele()]);
      this.appliquerMesse(messe);
      this.modeles.set(modeles);
      const m = messe;
      this.modifieDepuis.set(!!m.brouillons_le && Date.parse(m.modifie_le) - Date.parse(m.brouillons_le) > 1500);
      await this.chargerImage();
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.chargement.set(false);
    }
  }

  ngOnDestroy() {
    this.revoquerImage();
    clearTimeout(this.minuteurEtat);
  }

  // ---------- Utilitaires ----------
  protected val(e: Event) {
    return (e.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
  protected coche(e: Event) {
    return (e.target as HTMLInputElement).checked;
  }

  private appliquerMesse(m: Messe) {
    this.messe.set(m);
    this.sections.set(m.sections);
  }

  /** Exécute une modification, affiche l'état d'enregistrement et les erreurs. */
  private async suivre(action: () => Promise<void>) {
    this.erreur.set('');
    this.etat.set('Enregistrement…');
    clearTimeout(this.minuteurEtat);
    try {
      await action();
      this.modifieDepuis.set(true);
      this.etat.set('Enregistré ✓');
      this.minuteurEtat = setTimeout(() => this.etat.set(''), 2500);
    } catch (e) {
      this.etat.set('');
      this.erreur.set((e as Error).message);
    }
  }

  // ---------- En-tête de la messe ----------
  protected async enregistrerEntete(
    champ: 'titre' | 'date_messe' | 'preambule',
    valeur: string,
    element: HTMLInputElement | HTMLTextAreaElement,
  ) {
    const m = this.messe();
    if (!m) return;
    if (champ !== 'preambule' && !valeur.trim()) {
      element.value = champ === 'titre' ? m.titre : m.date_messe; // ces champs sont obligatoires
      this.erreur.set(champ === 'titre' ? 'Le titre est obligatoire.' : 'La date est obligatoire.');
      return;
    }
    const corps = {
      titre: champ === 'titre' ? valeur.trim() : m.titre,
      date_messe: champ === 'date_messe' ? valeur : m.date_messe,
      preambule: (champ === 'preambule' ? valeur : (m.preambule ?? '')).trim() || null,
    };
    if (corps.titre === m.titre && corps.date_messe === m.date_messe && corps.preambule === (m.preambule || null)) return;
    await this.suivre(async () => {
      const maj = await this.api.modifierMesse(this.id, corps);
      this.messe.update((x) => x && { ...x, titre: maj.titre, date_messe: maj.date_messe, preambule: maj.preambule });
    });
  }

  // ---------- Image ----------
  private revoquerImage() {
    if (this.urlImage) URL.revokeObjectURL(this.urlImage);
    this.urlImage = null;
  }
  private async chargerImage() {
    this.revoquerImage();
    this.imageUrl.set(null);
    if (!this.messe()?.a_une_image) return;
    try {
      this.urlImage = URL.createObjectURL(await this.api.lireImage(this.id));
      this.imageUrl.set(this.urlImage);
    } catch {
      /* image illisible : on affiche l'emplacement vide */
    }
  }
  protected async choisirImage(input: HTMLInputElement) {
    const fichier = input.files?.[0];
    input.value = '';
    if (!fichier) return;
    await this.suivre(async () => {
      const reduit = await redimensionnerImage(fichier);
      await this.api.envoyerImage(this.id, reduit);
      this.messe.update((m) => m && { ...m, a_une_image: true });
      await this.chargerImage();
    });
  }
  protected async retirerImage() {
    await this.suivre(async () => {
      await this.api.supprimerImage(this.id);
      this.messe.update((m) => m && { ...m, a_une_image: false });
      await this.chargerImage();
    });
  }

  // ---------- Sections ----------
  protected mode(s: Section): Mode {
    if (s.utiliser_texte != null) return s.utiliser_texte ? 'texte' : 'chant';
    return this.modes()[s.id] ?? (!s.chant_id && s.texte_libre ? 'texte' : 'chant');
  }
  private fixerMode(s: Section, mode: Mode) {
    this.modes.update((m) => ({ ...m, [s.id]: mode }));
  }
  protected retoucheInfo(s: Section) {
    const doc = [s.retouche_feuille ? 'la feuille de chant' : '', s.retouche_diapos ? 'le diaporama' : ''].filter(Boolean).join(' et ');
    return `Modifié à la main dans ${doc} depuis la génération du brouillon. Régénérer le brouillon écraserait cette retouche.`;
  }
  protected estIncomplete(s: Section) {
    return this.mode(s) === 'chant' ? !s.chant_id : !s.texte_libre?.trim();
  }

  private async patch(s: Section, p: SectionModif) {
    await this.suivre(async () => {
      const maj = await this.api.modifierSection(this.id, s.id, p);
      this.sections.update((l) => l.map((x) => (x.id === maj.id ? maj : x)));
    });
  }

  protected async renommer(s: Section, nom: string, element: HTMLInputElement) {
    if (nom.trim() === s.nom) return;
    if (!nom.trim()) {
      element.value = s.nom;
      this.erreur.set('Le nom d\'une section ne peut pas être vide.');
      return;
    }
    await this.patch(s, { nom: nom.trim() });
  }

  /** Bascule Chant / Texte libre sans rien effacer : le chant choisi et le texte saisi sont conservés,
   *  seul le choix final (celui affiché ici) est utilisé à la génération du brouillon. */
  protected async changerMode(s: Section, mode: Mode) {
    if (mode === this.mode(s)) return;
    this.selecteurPour.set(null);
    this.fixerMode(s, mode);
    await this.patch(s, { utiliser_texte: mode === 'texte' });
  }

  protected async choisirChant(s: Section, chant: ChantResume) {
    this.selecteurPour.set(null);
    this.fixerMode(s, 'chant');
    await this.patch(s, { chant_id: chant.id, utiliser_texte: false });
  }
  protected retirerChant(s: Section) {
    return this.patch(s, { chant_id: null });
  }

  // Chant différent pour le diaporama (ex. Credo ou Notre Père en version complète)
  protected async choisirChantDiapos(s: Section, chant: ChantResume) {
    this.selecteurDiaposPour.set(null);
    await this.patch(s, { chant_diapos_id: chant.id });
  }
  protected retirerChantDiapos(s: Section) {
    return this.patch(s, { chant_diapos_id: null });
  }

  /** Textes du jour sur aelf.org (lien construit avec la date de la messe), si possible dans une fenêtre pop-up. */
  protected urlAelf(date: string) {
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `https://www.aelf.org/${date}/romain/messe#messe1_lecture4` : null;
  }
  protected ouvrirAelf(evenement: Event, url: string) {
    const fenetre = window.open(url, 'aelf', 'popup=yes,width=900,height=800,resizable=yes,scrollbars=yes');
    if (fenetre) {
      fenetre.opener = null;
      evenement.preventDefault(); // le pop-up s'est ouvert : pas besoin de l'onglet du lien
    } // sinon (pop-up bloqué) : le lien s'ouvre normalement dans un nouvel onglet
  }

  protected async texteLibre(s: Section, valeur: string) {
    if (valeur.trim() === (s.texte_libre ?? '').trim()) return;
    await this.patch(s, { texte_libre: valeur.trim() || null, utiliser_texte: true });
  }
  protected async texteDiapos(s: Section, valeur: string) {
    if (valeur.trim() === (s.texte_diapos ?? '').trim()) return;
    await this.patch(s, { texte_diapos: valeur.trim() || null });
  }
  protected ouvrirTexteDiapos(s: Section) {
    this.diapoOuvert.update((o) => new Set(o).add(s.id));
  }
  protected diapoVisible(s: Section) {
    return !!s.texte_diapos || this.diapoOuvert().has(s.id);
  }
  protected afficherDiapos(s: Section, oui: boolean) {
    return this.patch(s, { afficher_diapos: oui });
  }

  protected async supprimerSection(s: Section) {
    if (!confirm(`Retirer la section « ${s.nom} » de cette messe ?`)) return;
    await this.suivre(async () => {
      await this.api.supprimerSection(this.id, s.id);
      this.sections.set((await this.api.lireMesse(this.id)).sections);
    });
  }

  /** Enregistre les sections de la messe (noms, ordre, affichage sur les diapos ; pas les chants) comme canevas. */
  protected async enregistrerCanevas() {
    const nom = window.prompt('Nom du canevas (ex. Noël, Pâques) :', '')?.trim();
    if (!nom) return;
    this.erreur.set('');
    this.infoCanevas.set('');
    try {
      let r;
      try {
        r = await this.api.enregistrerCanevas({ nom, messe_id: this.id });
      } catch (e) {
        if (!(e instanceof ErreurApi) || e.statut !== 409) throw e;
        if (!confirm(`Un canevas « ${nom} » existe déjà. Le remplacer par les sections de cette messe ?`)) return;
        r = await this.api.enregistrerCanevas({ nom, messe_id: this.id, remplacer: true });
      }
      this.infoCanevas.set(`Canevas « ${r.nom} » ${r.remplace ? 'remplacé' : 'enregistré'} (${r.nb_sections} sections). Il est proposé à la création d'une messe.`);
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  // ---------- Ordre ----------
  protected async deplacer(index: number, delta: -1 | 1) {
    const liste = [...this.sections()];
    const cible = index + delta;
    if (cible < 0 || cible >= liste.length) return;
    moveItemInArray(liste, index, cible);
    await this.enregistrerOrdre(liste);
  }
  protected async deposer(evt: CdkDragDrop<Section[]>) {
    if (evt.previousIndex === evt.currentIndex) return;
    const liste = [...this.sections()];
    moveItemInArray(liste, evt.previousIndex, evt.currentIndex);
    await this.enregistrerOrdre(liste);
  }
  private async enregistrerOrdre(liste: Section[]) {
    const avant = this.sections();
    this.sections.set(liste); // affichage immédiat
    await this.suivre(async () => {
      try {
        this.sections.set(await this.api.reordonnerSections(this.id, liste.map((s) => s.id)));
      } catch (e) {
        this.sections.set(avant);
        throw e;
      }
    });
  }

  // ---------- Ajout ----------
  protected async ajouterDepuisListe(select: HTMLSelectElement) {
    const v = select.value;
    select.value = '';
    if (!v) return;
    if (v === 'perso') {
      this.ajoutPerso.set(true);
      return;
    }
    const modele = this.modeles().find((m) => m.id === Number(v));
    if (modele) await this.ajouter(modele.nom, modele.id);
  }
  protected async ajouterPerso(nom: string) {
    if (!nom.trim()) return;
    this.ajoutPerso.set(false);
    await this.ajouter(nom.trim(), null);
  }
  private async ajouter(nom: string, modeleId: number | null) {
    await this.suivre(async () => {
      const s = await this.api.ajouterSection(this.id, { nom, section_modele_id: modeleId });
      this.sections.update((l) => [...l, s]);
    });
  }

  // ---------- Brouillons et PDF ----------
  protected async generer(type: TypeDocument) {
    this.occupe.update((o) => ({ ...o, [type]: true }));
    this.erreur.set('');
    try {
      let res: ResultatGeneration;
      try {
        res = await this.api.genererBrouillon(this.id, type, false);
      } catch (e) {
        if (!(e instanceof ErreurApi) || e.statut !== 409) throw e;
        if (!confirm('Un brouillon existe déjà. Le régénérer effacera vos modifications manuelles. Continuer ?')) return;
        res = await this.api.genererBrouillon(this.id, type, true);
      }
      this.avertissements.update((a) => ({ ...a, [type]: res.avertissements }));
      const maj = await this.api.lireMesse(this.id);
      this.messe.update(
        (m) =>
          m && {
            ...m,
            brouillons_le: maj.brouillons_le,
            modifie_le: maj.modifie_le,
            a_brouillon_feuille: maj.a_brouillon_feuille,
            a_brouillon_diapos: maj.a_brouillon_diapos,
          },
      );
      this.modifieDepuis.set(false);
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.update((o) => ({ ...o, [type]: false }));
    }
  }

  protected async telecharger(type: TypeDocument) {
    const m = this.messe();
    if (!m) return;
    this.erreur.set('');
    try {
      const blob = await this.api.telechargerPdf(this.id, type);
      const lien = document.createElement('a');
      const url = URL.createObjectURL(blob);
      const nom =
        type === 'feuille' ? nomPdfFeuille(m.titre, m.date_messe) : nomPdfDiapos(m.titre, m.date_messe);
      lien.href = url;
      lien.download = `${nom}.pdf`;
      lien.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }
}

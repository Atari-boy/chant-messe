import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { moveItemInArray } from '@angular/cdk/drag-drop';
import { ApiService } from '../api.service';
import { Chant, PartieChant, SectionModele } from '../models';
import { analyserChantCollage, libelle, ordreHabituel } from '../shared/chant-collage';
import { supprimerChantAvecConfirmation } from '../shared/suppression-chant';

@Component({
  selector: 'app-chant-editeur',
  imports: [RouterLink],
  templateUrl: './chant-editeur.html',
})
export class ChantEditeur implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  protected readonly id = this.route.snapshot.paramMap.get('id') ? Number(this.route.snapshot.paramMap.get('id')) : null;

  protected readonly titre = signal('');
  protected readonly auteur = signal('');
  protected readonly notes = signal('');
  protected readonly urlEcoute = signal('');
  protected readonly urlPartition = signal('');
  protected readonly parties = signal<PartieChant[]>([]);
  protected readonly sequence = signal<string[]>([]);
  protected readonly sectionsHab = signal<number[]>([]);
  protected readonly modeles = signal<SectionModele[]>([]);

  protected readonly chargement = signal(true);
  protected readonly occupe = signal(false);
  protected readonly erreur = signal('');
  protected readonly enregistre = signal(false);
  protected readonly modifie = signal(false);
  protected readonly collageOuvert = signal(false);
  protected readonly collageAvertissements = signal<string[]>([]);
  protected readonly commencerParRefrain = signal(true);

  protected readonly libelle = libelle;
  protected readonly aRefrain = computed(() => this.parties().some((p) => p.type === 'refrain'));

  /** Points à corriger ou à vérifier avant d'enregistrer. */
  protected readonly problemes = computed(() => {
    const liste: string[] = [];
    if (!this.titre().trim()) liste.push('Le titre est obligatoire.');
    const parties = this.parties();
    if (parties.length === 0) liste.push('Ajoutez au moins un refrain ou un couplet.');
    for (const p of parties) if (!p.texte.trim()) liste.push(`« ${libelle(p.cle)} » n'a pas de texte.`);
    if (parties.length && this.sequence().length === 0) liste.push('L\'ordre de chant est vide.');
    for (const p of parties) {
      if (this.sequence().length && !this.sequence().includes(p.cle)) {
        liste.push(`« ${libelle(p.cle)} » n'est pas dans l'ordre de chant.`);
      }
    }
    for (const [nom, v] of [['chant', this.urlEcoute()], ['la partition', this.urlPartition()]] as const) {
      if (v.trim() && !/^https?:\/\/\S+$/i.test(v.trim())) liste.push(`Le lien vers ${nom} doit commencer par http:// ou https://.`);
    }
    return liste;
  });
  protected readonly importe = signal(false);
  protected readonly aVerifier = signal(false);
  protected readonly peutEnregistrer = computed(() => this.problemes().length === 0 && !this.occupe());

  async ngOnInit() {
    try {
      this.modeles.set(await this.api.sectionsModele());
      if (this.id) {
        const c = await this.api.lireChant(this.id);
        this.titre.set(c.titre);
        this.auteur.set(c.auteur ?? '');
        this.notes.set(c.notes ?? '');
        this.urlEcoute.set(c.url_ecoute ?? '');
        this.urlPartition.set(c.url_partition ?? '');
        this.parties.set(c.parties);
        this.sequence.set(c.sequence);
        this.sectionsHab.set(c.sections_habituelles);
        this.importe.set(!!c.importe);
        this.aVerifier.set(!!c.a_verifier);
      }
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.chargement.set(false);
    }
  }

  protected val(e: Event) {
    return (e.target as HTMLInputElement | HTMLTextAreaElement).value;
  }
  protected touche() {
    this.modifie.set(true);
    this.enregistre.set(false);
  }

  // ---------- Informations ----------
  protected changerTitre(v: string) {
    this.titre.set(v);
    this.touche();
  }
  protected changerAuteur(v: string) {
    this.auteur.set(v);
    this.touche();
  }
  protected changerUrlEcoute(v: string) {
    this.urlEcoute.set(v);
    this.touche();
  }
  protected changerUrlPartition(v: string) {
    this.urlPartition.set(v);
    this.touche();
  }
  protected changerNotes(v: string) {
    this.notes.set(v);
    this.touche();
  }
  protected basculerSection(id: number, coche: boolean) {
    this.sectionsHab.update((l) => (coche ? [...new Set([...l, id])] : l.filter((x) => x !== id)));
    this.touche();
  }

  // ---------- Parties ----------
  protected ajouterRefrain() {
    if (this.aRefrain()) return;
    this.parties.update((l) => [{ cle: 'refrain', type: 'refrain', numero: null, texte: '' }, ...l]);
    this.touche();
  }
  protected ajouterCouplet() {
    const suivant = Math.max(0, ...this.parties().filter((p) => p.type === 'couplet').map((p) => p.numero ?? 0)) + 1;
    this.parties.update((l) => [...l, { cle: `c${suivant}`, type: 'couplet', numero: suivant, texte: '' }]);
    this.touche();
  }
  protected changerTexte(cle: string, texte: string) {
    this.parties.update((l) => l.map((p) => (p.cle === cle ? { ...p, texte } : p)));
    this.touche();
  }
  protected supprimerPartie(p: PartieChant) {
    if (p.texte.trim() && !confirm(`Supprimer « ${libelle(p.cle)} » et ses paroles ?`)) return;
    this.parties.update((l) => l.filter((x) => x.cle !== p.cle));
    this.sequence.update((l) => l.filter((c) => c !== p.cle));
    this.touche();
  }

  // ---------- Ordre de chant ----------
  protected ajouterALOrdre(cle: string) {
    this.sequence.update((l) => [...l, cle]);
    this.touche();
  }
  protected retirerDeLOrdre(i: number) {
    this.sequence.update((l) => l.filter((_, k) => k !== i));
    this.touche();
  }
  protected deplacer(i: number, delta: -1 | 1) {
    const l = [...this.sequence()];
    if (i + delta < 0 || i + delta >= l.length) return;
    moveItemInArray(l, i, i + delta);
    this.sequence.set(l);
    this.touche();
  }
  protected genererOrdre() {
    this.sequence.set(ordreHabituel(this.parties(), this.commencerParRefrain()));
    this.touche();
  }

  // ---------- Collage rapide ----------
  protected analyserCollage(texte: string) {
    if (!texte.trim()) return;
    if (this.parties().some((p) => p.texte.trim()) && !confirm('Remplacer les paroles et l\'ordre de chant actuels par le texte collé ?')) return;
    const r = analyserChantCollage(texte);
    this.parties.set(r.parties);
    this.sequence.set(r.sequence);
    this.collageAvertissements.set(r.avertissements);
    this.collageOuvert.set(false);
    this.touche();
  }

  // ---------- Enregistrement ----------
  protected async enregistrer() {
    if (!this.peutEnregistrer()) return;
    this.occupe.set(true);
    this.erreur.set('');
    const corps: Chant = {
      titre: this.titre().trim(),
      auteur: this.auteur().trim() || null,
      notes: this.notes().trim() || null,
      url_ecoute: this.urlEcoute().trim() || null,
      url_partition: this.urlPartition().trim() || null,
      parties: this.parties().map((p) => ({ ...p, texte: p.texte.trim() })),
      sequence: this.sequence(),
      sections_habituelles: this.sectionsHab(),
    };
    try {
      if (this.id) {
        const c = await this.api.modifierChant(this.id, corps);
        // les clés des parties « autre » changent à l'enregistrement : on reprend l'état du serveur
        this.parties.set(c.parties);
        this.sequence.set(c.sequence);
        this.modifie.set(false);
        this.enregistre.set(true);
      } else {
        await this.api.creerChant(corps);
        this.modifie.set(false);
        await this.router.navigate(['/chants']);
      }
    } catch (e) {
      this.erreur.set((e as Error).message);
    } finally {
      this.occupe.set(false);
    }
  }

  protected async basculerVerification() {
    if (!this.id) return;
    try {
      const r = await this.api.marquerChantVerifie(this.id, !this.aVerifier());
      this.aVerifier.set(r.a_verifier);
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }

  protected async supprimer() {
    if (!this.id) return;
    try {
      if (await supprimerChantAvecConfirmation(this.api, { id: this.id, titre: this.titre() })) {
        this.modifie.set(false);
        await this.router.navigate(['/chants']);
      }
    } catch (e) {
      this.erreur.set((e as Error).message);
    }
  }
}

import { TableauMensuel } from './shared/tableau';
import { OperationsService } from './shared/operations';
import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, tap } from 'rxjs';
import {
  BlocFeuille,
  Canevas,
  Chant,
  DiapoBrouillon,
  ChantResume,
  Messe,
  MesseResume,
  ResultatGeneration,
  Section,
  SectionModele,
  SectionModif,
  TypeDocument,
} from './models';

const CLE_JETON = 'api_token';

export const lireJeton = () => {
  try {
    return localStorage.getItem(CLE_JETON) ?? '';
  } catch {
    return '';
  }
};

/** Erreur d'API avec le code HTTP et le message en français renvoyé par le serveur. */
export class ErreurApi extends Error {
  constructor(
    message: string,
    public statut: number,
    public details?: unknown,
  ) {
    super(message);
  }
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);
  private readonly operations = inject(OperationsService);

  /** Vrai dès que le serveur répond 401 : l'interface demande alors le jeton d'accès. */
  readonly nonAutorise = signal(false);

  enregistrerJeton(jeton: string) {
    try {
      localStorage.setItem(CLE_JETON, jeton.trim());
    } catch {
      /* stockage indisponible : le jeton ne sera pas conservé */
    }
    this.nonAutorise.set(false);
  }

  /** `libelle` : opération longue, suivie dans le bandeau (elle continue si on change de page). */
  private async appel<T>(requete: Promise<T>, libelle?: string, toujours = false): Promise<T> {
    const suivie = libelle ? this.operations.demarrer(libelle) : null;
    try {
      const r = await requete;
      suivie?.fin(`${libelle} : terminé.`, toujours);
      return r;
    } catch (e) {
      const err = await this.traduire(e);
      suivie?.echec(err.message);
      throw err;
    }
  }

  private async traduire(e: unknown): Promise<Error> {
    if (!(e instanceof HttpErrorResponse)) return e as Error;
    let corps: unknown = e.error;
    if (corps instanceof Blob) {
      try {
        corps = JSON.parse(await corps.text());
      } catch {
        corps = null;
      }
    }
    const msg = (corps as { erreur?: string } | null)?.erreur;
    if (e.status === 0) return new ErreurApi('Serveur injoignable. Vérifiez qu\'il est démarré.', 0);
    return new ErreurApi(msg ?? `Erreur ${e.status}`, e.status, (corps as { details?: unknown } | null)?.details);
  }

  // ---------- Messes ----------
  listerMesses() {
    return this.appel(firstValueFrom(this.http.get<MesseResume[]>('/api/messes')));
  }
  creerMesse(m: { titre: string; date_messe: string; canevas_id?: number | null }) {
    return this.appel(firstValueFrom(this.http.post<Messe>('/api/messes', m)));
  }
  analyserTableau(fichier: File) {
    return this.appel(
      firstValueFrom(this.http.post<TableauMensuel>('/api/tableaux/analyser', fichier, { headers: { 'Content-Type': 'application/pdf' } })), 'Analyse du tableau mensuel', false);
  }
  creerMessesLot(body: {
    messes: { titre: string; date_messe: string; sections: { nom: string; chant_id?: number | null; texte_libre?: string | null; couplets?: string | null; afficher_diapos?: boolean }[] }[];
  }) {
    return this.appel(
      firstValueFrom(this.http.post<{ id: number; titre: string; date_messe: string; non_placees: string[] }[]>('/api/messes/lot', body)), 'Création des messes', true);
  }
  dupliquerMesse(id: number, m: { titre: string; date_messe: string }) {
    return this.appel(firstValueFrom(this.http.post<Messe>(`/api/messes/${id}/dupliquer`, m)));
  }
  lireMesse(id: number) {
    return this.appel(firstValueFrom(this.http.get<Messe>(`/api/messes/${id}`)));
  }
  modifierMesse(id: number, m: { titre: string; date_messe: string; preambule: string | null }) {
    return this.appel(firstValueFrom(this.http.put<Messe>(`/api/messes/${id}`, m)));
  }
  supprimerMessesEnLot(opts: { ids?: number[]; tous?: boolean }) {
    return this.appel(firstValueFrom(this.http.post<{ supprimees: number }>('/api/messes/suppression', opts)), 'Suppression de messes', false);
  }
  supprimerMesse(id: number) {
    return this.appel(firstValueFrom(this.http.delete<void>(`/api/messes/${id}`)));
  }

  // ---------- Sections ----------
  sectionsModele() {
    return this.appel(firstValueFrom(this.http.get<SectionModele[]>('/api/sections-modele')));
  }
  ajouterSection(messeId: number, s: { nom: string; section_modele_id?: number | null }) {
    return this.appel(firstValueFrom(this.http.post<Section>(`/api/messes/${messeId}/sections`, s)));
  }
  modifierSection(messeId: number, sectionId: number, patch: SectionModif) {
    return this.appel(firstValueFrom(this.http.patch<Section>(`/api/messes/${messeId}/sections/${sectionId}`, patch)));
  }
  supprimerSection(messeId: number, sectionId: number) {
    return this.appel(firstValueFrom(this.http.delete<void>(`/api/messes/${messeId}/sections/${sectionId}`)));
  }
  reordonnerSections(messeId: number, ids: number[]) {
    return this.appel(firstValueFrom(this.http.put<Section[]>(`/api/messes/${messeId}/sections/ordre`, { ids })));
  }

  // ---------- Chants ----------
  chercherChants(opts: { q?: string; section?: number; limite?: number; statut?: 'importe' | 'a_verifier' } = {}) {
    const params: Record<string, string> = {};
    if (opts.q) params['q'] = opts.q;
    if (opts.section) params['section'] = String(opts.section);
    if (opts.limite) params['limite'] = String(opts.limite);
    if (opts.statut) params['statut'] = opts.statut;
    return this.appel(firstValueFrom(this.http.get<ChantResume[]>('/api/chants', { params })));
  }

  lireChant(id: number) {
    return this.appel(firstValueFrom(this.http.get<Chant>(`/api/chants/${id}`)));
  }
  creerChant(c: Chant) {
    return this.appel(firstValueFrom(this.http.post<Chant>('/api/chants', c)));
  }
  modifierChant(id: number, c: Chant) {
    return this.appel(firstValueFrom(this.http.put<Chant>(`/api/chants/${id}`, c)));
  }
  dupliquerChant(id: number) {
    return this.appel(firstValueFrom(this.http.post<Chant>(`/api/chants/${id}/dupliquer`, {})));
  }
  /** Fichier de sauvegarde (JSON) des chants désignés, ou de tous. */
  sauvegarderChants(opts: { ids?: number[]; tous?: boolean }) {
    return this.appel(firstValueFrom(this.http.post('/api/chants/sauvegarde', opts, { responseType: 'blob' })), 'Sauvegarde des chants', true);
  }
  restaurerChants(mode: 'fusion' | 'remplacement', sauvegarde: unknown) {
    return this.appel(
      firstValueFrom(
        this.http.post<{ mode: string; ajoutes: number; ignores: string[]; supprimes: number }>('/api/chants/restauration', { mode, sauvegarde }),
      ), 'Restauration des chants', true);
  }
  marquerChantVerifie(id: number, a_verifier: boolean) {
    return this.appel(firstValueFrom(this.http.patch<{ a_verifier: boolean }>(`/api/chants/${id}/verification`, { a_verifier })));
  }
  /** Sans force : erreur 409 (avec `chants_utilises`) si des chants sont utilisés dans des messes. */
  supprimerChantsEnLot(opts: { ids?: number[]; tous?: boolean; force?: boolean }) {
    return this.appel(firstValueFrom(this.http.post<{ supprimes: number }>('/api/chants/suppression', opts)));
  }
  /** Sans force : erreur 409 (avec la liste des messes concernées) si le chant est utilisé. */
  supprimerChant(id: number, force = false) {
    return this.appel(
      firstValueFrom(this.http.delete<{ sections_videes: number }>(`/api/chants/${id}`, { params: force ? { force: 'true' } : {} })),
    );
  }

  // ---------- PDF insérés dans le diaporama ----------
  envoyerPdf(messeId: number, fichier: File) {
    return this.appel(
      firstValueFrom(
        this.http.post<{ id: number; nom: string; nb_pages: number }>(`/api/messes/${messeId}/pdfs`, fichier, {
          headers: { 'Content-Type': 'application/pdf' },
          params: { nom: fichier.name },
        }),
      ),
    );
  }
  lirePdfInsere(messeId: number, pdfId: number) {
    return this.appel(firstValueFrom(this.http.get(`/api/messes/${messeId}/pdfs/${pdfId}`, { responseType: 'blob' })));
  }

  // ---------- Canevas ----------
  listerCanevas() {
    return this.appel(firstValueFrom(this.http.get<Canevas[]>('/api/canevas')));
  }
  enregistrerCanevas(c: { nom: string; messe_id: number; remplacer?: boolean }) {
    return this.appel(
      firstValueFrom(this.http.post<{ id: number; nom: string; nb_sections: number; remplace: boolean }>('/api/canevas', c)),
    );
  }
  renommerCanevas(id: number, nom: string) {
    return this.appel(firstValueFrom(this.http.patch<Canevas>(`/api/canevas/${id}`, { nom })));
  }
  supprimerCanevas(id: number) {
    return this.appel(firstValueFrom(this.http.delete<void>(`/api/canevas/${id}`)));
  }

  // ---------- Image de la messe ----------
  envoyerImage(messeId: number, image: Blob) {
    return this.appel(
      firstValueFrom(
        this.http.put<unknown>(`/api/messes/${messeId}/image`, image, { headers: { 'Content-Type': image.type } }),
      ),
    );
  }
  lireImage(messeId: number) {
    return this.appel(firstValueFrom(this.http.get(`/api/messes/${messeId}/image`, { responseType: 'blob' })));
  }
  supprimerImage(messeId: number) {
    return this.appel(firstValueFrom(this.http.delete<void>(`/api/messes/${messeId}/image`)));
  }

  // ---------- Brouillons et PDF ----------
  genererBrouillon(messeId: number, type: TypeDocument, force: boolean) {
    const chemin = type === 'feuille' ? 'feuille' : 'diapos';
    return this.appel(
      firstValueFrom(
        this.http.post<ResultatGeneration>(`/api/messes/${messeId}/${chemin}/brouillon`, {}, {
          params: force ? { force: 'true' } : {},
        }),
      ),
    );
  }
  lireBrouillonFeuille(messeId: number) {
    return this.appel(firstValueFrom(this.http.get<{ blocs: BlocFeuille[] }>(`/api/messes/${messeId}/feuille/brouillon`)));
  }
  enregistrerBrouillonFeuille(messeId: number, blocs: BlocFeuille[]) {
    return this.appel(firstValueFrom(this.http.put<{ blocs: BlocFeuille[] }>(`/api/messes/${messeId}/feuille/brouillon`, { blocs })));
  }
  lireBrouillonDiapos(messeId: number) {
    return this.appel(firstValueFrom(this.http.get<{ diapos: DiapoBrouillon[] }>(`/api/messes/${messeId}/diapos/brouillon`)));
  }
  enregistrerBrouillonDiapos(messeId: number, diapos: DiapoBrouillon[]) {
    return this.appel(firstValueFrom(this.http.put<{ diapos: DiapoBrouillon[] }>(`/api/messes/${messeId}/diapos/brouillon`, { diapos })));
  }
  /** Tableau mensuel (PDF) des messes données. */
  telechargerTableauMensuel(ids: number[]) {
    return this.appel(firstValueFrom(this.http.post('/api/messes/tableau.pdf', { ids }, { responseType: 'blob' })), 'Génération du tableau mensuel (PDF)', true);
  }
  telechargerPdf(messeId: number, type: TypeDocument) {
    const chemin = type === 'feuille' ? 'feuille.pdf' : 'diapos.pdf';
    return this.appel(
      firstValueFrom(this.http.get(`/api/messes/${messeId}/${chemin}`, { responseType: 'blob' })),
      `Génération du PDF ${type === 'feuille' ? 'de la feuille de chant' : 'du diaporama'}`,
      true,
    );
  }
}

/** Ajoute le jeton d'accès (s'il existe) et signale les réponses 401. */
export const jetonInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(ApiService);
  const jeton = lireJeton();
  const requete = jeton ? req.clone({ setHeaders: { Authorization: `Bearer ${jeton}` } }) : req;
  return next(requete).pipe(
    tap({
      error: (e) => {
        if (e instanceof HttpErrorResponse && e.status === 401) api.nonAutorise.set(true);
      },
    }),
  );
};

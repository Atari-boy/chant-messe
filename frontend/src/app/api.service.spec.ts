import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiService, ErreurApi, jetonInterceptor } from './api.service';

describe('ApiService', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([jetonInterceptor])), provideHttpClientTesting()],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  it('envoie le jeton quand il est enregistré', async () => {
    api.enregistrerJeton('secret');
    const p = api.listerMesses();
    const req = http.expectOne('/api/messes');
    expect(req.request.headers.get('Authorization')).toBe('Bearer secret');
    req.flush([]);
    await p;
  });

  it('n\'envoie pas d\'en-tête sans jeton', async () => {
    const p = api.listerMesses();
    const req = http.expectOne('/api/messes');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush([]);
    await p;
  });

  it('traduit les erreurs du serveur et signale les 401', async () => {
    const p = api.lireMesse(3);
    http.expectOne('/api/messes/3').flush({ erreur: 'Accès refusé' }, { status: 401, statusText: 'Unauthorized' });
    await expect(p).rejects.toMatchObject({ message: 'Accès refusé', statut: 401 });
    expect(api.nonAutorise()).toBe(true);
  });

  it('lit le message d\'une erreur renvoyée sous forme de blob (PDF)', async () => {
    const p = api.telechargerPdf(1, 'feuille');
    const blob = new Blob([JSON.stringify({ erreur: 'Aucun brouillon' })], { type: 'application/json' });
    http.expectOne('/api/messes/1/feuille.pdf').flush(blob, { status: 409, statusText: 'Conflict' });
    const err = await p.catch((e) => e);
    expect(err).toBeInstanceOf(ErreurApi);
    expect(err.message).toBe('Aucun brouillon');
    expect(err.statut).toBe(409);
  });

  it('demande la régénération forcée avec ?force=true', async () => {
    const p = api.genererBrouillon(2, 'diapos', true);
    const req = http.expectOne((r) => r.url === '/api/messes/2/diapos/brouillon');
    expect(req.request.params.get('force')).toBe('true');
    req.flush({ avertissements: [] });
    await p;
  });
});

import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'messes' },
  { path: 'messes', title: 'Messes', loadComponent: () => import('./pages/messes-liste').then((m) => m.MessesListe) },
  { path: 'messes/import-tableau', title: 'Importer un tableau', loadComponent: () => import('./pages/tableau-import').then((m) => m.TableauImport) },
  {
    path: 'messes/:id',
    title: 'Assemblage de la messe',
    loadComponent: () => import('./pages/messe-editeur').then((m) => m.MesseEditeur),
  },
  {
    path: 'messes/:id/brouillon/:type',
    title: 'Retouche du brouillon',
    loadComponent: () => import('./pages/brouillon-editeur').then((m) => m.BrouillonEditeur),
  },
  { path: 'canevas', title: 'Canevas', loadComponent: () => import('./pages/canevas-liste').then((m) => m.CanevasListe) },
  { path: 'chants', title: 'Chants', loadComponent: () => import('./pages/chants-liste').then((m) => m.ChantsListe) },
  { path: 'chants/import', title: 'Importer des chants', loadComponent: () => import('./pages/chants-import').then((m) => m.ChantsImport) },
  {
    path: 'chants/nouveau',
    title: 'Nouveau chant',
    loadComponent: () => import('./pages/chant-editeur').then((m) => m.ChantEditeur),
  },
  {
    path: 'chants/:id',
    title: 'Modifier un chant',
    loadComponent: () => import('./pages/chant-editeur').then((m) => m.ChantEditeur),
  },
  { path: '**', redirectTo: 'messes' },
];

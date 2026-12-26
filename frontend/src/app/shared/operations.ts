import { Injectable, signal } from '@angular/core';

export interface OperationEnCours {
  id: number;
  libelle: string;
  detail: string;
}
export interface Notice {
  id: number;
  texte: string;
  erreur: boolean;
}

export interface Operation {
  /** Précise l'avancement (« 12 / 40 »). */
  maj(detail: string): void;
  /** Termine ; `message` est affiché dans le bandeau (toujours si `toujours`, sinon seulement si l'opération a été longue). */
  fin(message?: string, toujours?: boolean): void;
  echec(message: string): void;
}

/**
 * Suivi des opérations longues (génération de PDF, import, sauvegarde, restauration…).
 * Elles se poursuivent en arrière-plan quand on change de page : le bandeau de l'application
 * les signale, et prévient qu'il ne faut pas fermer l'onglet. Fermer l'onglet demande confirmation.
 */
@Injectable({ providedIn: 'root' })
export class OperationsService {
  readonly enCours = signal<OperationEnCours[]>([]);
  readonly notices = signal<Notice[]>([]);
  private compteur = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', (e) => {
        if (this.enCours().length) {
          e.preventDefault();
          e.returnValue = '';
        }
      });
    }
  }

  demarrer(libelle: string): Operation {
    const id = ++this.compteur;
    const debut = Date.now();
    this.enCours.update((l) => [...l, { id, libelle, detail: '' }]);
    const retirer = () => this.enCours.update((l) => l.filter((o) => o.id !== id));
    const notifier = (texte: string, erreur: boolean) => {
      this.notices.update((l) => [...l, { id, texte, erreur }]);
      if (!erreur) setTimeout(() => this.fermer(id), 12_000);
    };
    return {
      maj: (detail) => this.enCours.update((l) => l.map((o) => (o.id === id ? { ...o, detail } : o))),
      fin: (message, toujours = false) => {
        retirer();
        if (message && (toujours || Date.now() - debut > 1500)) notifier(message, false);
      },
      echec: (message) => {
        retirer();
        notifier(`${libelle} : échec — ${message}`, true);
      },
    };
  }

  /** Suit une promesse : succès → `messageFin` (si fourni), échec → message d'erreur. */
  async suivre<T>(libelle: string, promesse: Promise<T>, messageFin?: string, toujours = false): Promise<T> {
    const op = this.demarrer(libelle);
    try {
      const r = await promesse;
      op.fin(messageFin ?? `${libelle} : terminé.`, toujours);
      return r;
    } catch (e) {
      op.echec((e as Error).message);
      throw e;
    }
  }

  fermer(id: number) {
    this.notices.update((l) => l.filter((n) => n.id !== id));
  }
}

import { ApiService, ErreurApi } from '../api.service';
import { UtilisationChant } from '../models';
import { dateLongue } from './dates';

/**
 * Supprime un chant après confirmation. S'il est utilisé dans des messes, le serveur refuse (409) :
 * on liste alors les messes concernées et on redemande confirmation avant de forcer.
 * Renvoie true si le chant a été supprimé.
 */
export async function supprimerChantAvecConfirmation(
  api: ApiService,
  chant: { id: number; titre: string },
): Promise<boolean> {
  if (!confirm(`Supprimer définitivement le chant « ${chant.titre} » de la bibliothèque ?`)) return false;
  try {
    await api.supprimerChant(chant.id);
    return true;
  } catch (e) {
    if (!(e instanceof ErreurApi) || e.statut !== 409) throw e;
    const usages = ((e.details as { utilisations?: UtilisationChant[] } | undefined)?.utilisations ?? []).slice(0, 8);
    const liste = usages.map((u) => `• ${u.titre} (${dateLongue(u.date_messe)}) — ${u.section}`).join('\n');
    const ok = confirm(
      `Ce chant est utilisé dans des messes :\n${liste}\n\nLe supprimer videra ces sections (les brouillons déjà générés ne changent pas). Supprimer quand même ?`,
    );
    if (!ok) return false;
    await api.supprimerChant(chant.id, true);
    return true;
  }
}

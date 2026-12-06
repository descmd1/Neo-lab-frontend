import type { CatalogueTemplate } from './api/contract';
import { NetworkError } from './api/contract';
import { api } from './api';
import { kvGet, kvSet } from './db/local-db';

const KEY = 'catalogueTemplates';

/**
 * FE-07: the preloaded afro food catalogue. Fetched when online and kept on the phone,
 * so the picker still works offline after the first visit.
 */
export async function getCatalogueTemplates(): Promise<{ templates: CatalogueTemplate[]; fromCache: boolean }> {
  try {
    const templates = await api().listCatalogueTemplates();
    await kvSet(KEY, templates);
    return { templates, fromCache: false };
  } catch (e) {
    if (!(e instanceof NetworkError)) throw e;
    const cached = await kvGet<CatalogueTemplate[]>(KEY);
    if (!cached) throw e;
    return { templates: cached, fromCache: true };
  }
}

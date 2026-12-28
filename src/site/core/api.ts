/** Bauplan lesen und speichern. Kein Undo (wie alle Extensions); meldet `site.changed`. */
import { SITE_EXTENSION_KEY, isEmptySite, normalizeSite, type SiteSpec } from '../../../shared/site';
import type { EventBus } from '../../core/events';
import type { WorldStore } from '../../core/store';

export interface SiteCtx {
  store: WorldStore;
  bus: EventBus;
}
export function getSite(ctx: Pick<SiteCtx, 'store'>): SiteSpec {
  return normalizeSite(ctx.store.getState().world.extensions?.[SITE_EXTENSION_KEY]);
}
/** Speichert (bereinigt) und gibt den gespeicherten Stand zurück. */
export function saveSite(ctx: SiteCtx, site: SiteSpec): SiteSpec {
  const clean = normalizeSite(site);
  ctx.store.getState().setExtension(SITE_EXTENSION_KEY, isEmptySite(clean) ? undefined : clean);
  ctx.bus.emit('site.changed', {});
  return clean;
}

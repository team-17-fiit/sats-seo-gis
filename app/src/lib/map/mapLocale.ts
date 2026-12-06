// Texty MapLibre v jazyku stránky (T4-14). Bez nich má canvas aria-label "Map" a tlačidlá "Zoom in" aj na SK stránke.
import type { MapOptions } from './types';

/** Preklad textov MapLibre (ID z maplibre-gl src/ui/default_locale) – len tie, ktoré mapa používa. */
export function localeFor(opts: MapOptions): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  if (opts.label) out['Map.Title'] = opts.label;
  if (opts.ui) {
    out['NavigationControl.ZoomIn'] = opts.ui.zoomIn;
    out['NavigationControl.ZoomOut'] = opts.ui.zoomOut;
    out['NavigationControl.ResetBearing'] = opts.ui.resetBearing;
    out['AttributionControl.ToggleAttribution'] = opts.ui.attribution;
    out['Popup.Close'] = opts.ui.closePopup;
  }
  return Object.keys(out).length ? out : undefined;
}

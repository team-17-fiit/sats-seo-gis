// Falošná implementácia pre unit testy (TestContext z kap. 5.1.4): zaznamenáva volania.
import type { FeatureCollection, LayerSpec, LineFeature, LngLat, MapAdapter, MapOptions, PointFeature, Unsubscribe } from './types';

export class FakeMapAdapter implements MapAdapter {
  readonly kind = 'fake' as const;
  mounted: MapOptions | null = null;
  view: { center: LngLat; zoom: number } | null = null;
  layers: LayerSpec[] = [];
  /** vypnuté vrstvy (setLayerVisible, T5-17) */
  hidden = new Set<string>();
  destroyed = false;
  /** otvorená bublina (openPopup) – null, keď žiadna nie je */
  popup: { lngLat: LngLat; content: HTMLElement; onClose: () => void } | null = null;
  private handlers = new Set<(id: string) => void>();
  private mapHandlers = new Set<(lngLat: LngLat) => void>();

  async mount(_el: HTMLElement, opts: MapOptions): Promise<void> {
    this.mounted = opts;
    this.view = { center: opts.center, zoom: opts.zoom };
  }

  setView(center: LngLat, zoom: number): void {
    this.view = { center, zoom };
  }

  addLayer(spec: LayerSpec): void {
    this.layers.push(spec);
  }

  onPoiClick(cb: (id: string) => void): Unsubscribe {
    this.handlers.add(cb);
    return () => this.handlers.delete(cb);
  }

  /** Testovacia pomôcka: nasimuluje klik na POI. */
  click(id: string): void {
    this.handlers.forEach((cb) => cb(id));
  }

  onMapClick(cb: (lngLat: LngLat) => void): Unsubscribe {
    this.mapHandlers.add(cb);
    return () => this.mapHandlers.delete(cb);
  }

  /** Testovacia pomôcka: nasimuluje klik na voľné miesto mapy. */
  clickAt(lngLat: LngLat): void {
    this.mapHandlers.forEach((cb) => cb(lngLat));
  }

  setLayerData(id: string, data: FeatureCollection<PointFeature> | FeatureCollection<LineFeature>): void {
    const i = this.layers.findIndex((l) => l.id === id);
    const layer = this.layers[i];
    if (layer?.kind === 'points') this.layers[i] = { ...layer, data: data as FeatureCollection<PointFeature> };
    if (layer?.kind === 'line') this.layers[i] = { ...layer, data: data as FeatureCollection<LineFeature> };
  }

  getView(): { center: LngLat; zoom: number } {
    return this.view ?? { center: [0, 0], zoom: 0 };
  }

  openPopup(lngLat: LngLat, content: HTMLElement, onClose: () => void): Unsubscribe {
    const popup = { lngLat, content, onClose };
    this.popup = popup;
    return () => {
      if (this.popup === popup) this.popup = null;
    };
  }

  /** Testovacia pomôcka: používateľ zavrel bublinu krížikom. */
  closePopup(): void {
    const popup = this.popup;
    this.popup = null;
    popup?.onClose();
  }

  setLayerVisible(id: string, visible: boolean): void {
    if (visible) this.hidden.delete(id);
    else this.hidden.add(id);
  }

  destroy(): void {
    this.destroyed = true;
    this.handlers.clear();
    this.mapHandlers.clear();
  }
}

// MapLibre GL JS implementácia MapAdapter. Jediné miesto v aplikácii, ktoré importuje maplibre-gl.
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Protocol } from 'pmtiles';
import { BASEMAP_URL, withBasePath } from '../site';
import { BASEMAP_FONT, basemapStylePath, resolveBasemapStyle } from './basemapStyle';
import { resolveClusterOptions } from './cluster';
import { localeFor } from './mapLocale';
import { pmtilesSource } from './pmtilesSource';
import { poiGroupLayerId, tilesPathsFilter } from './surroundings';
import { POI_GROUPS, poiGroupFilter } from './style';
import {
  UNESCO_COLOR, type FeatureCollection, type LayerSpec, type LngLat, type MapAdapter, type MapOptions, type PointFeature,
  type LineFeature, type TilesLayerSpec, type Unsubscribe,
} from './types';

const IS_UNESCO: maplibregl.ExpressionSpecification = ['==', ['get', 'unesco'], true];

// Záložná podkladová mapa (OSM, ODbL) z OpenFreeMap – len keď vlastná nie je nasadená (lokálny vývoj bez
// NEXT_PUBLIC_BASEMAP). Na webe ide podkladová mapa z nášho basemap.pmtiles so štýlom z basemapStyle.ts (T4-02).
export const DEFAULT_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

/**
 * Vlastná podkladová mapa, ak je nasadená: štýl /map/style-{sk,en}.json (vygenerovaný pri nasadení, T4-02)
 * s adresou nášho webu. Inak – alebo keď sa štýl nepodarí stiahnuť – OpenFreeMap.
 */
async function defaultStyle(): Promise<maplibregl.StyleSpecification | string> {
  if (!BASEMAP_URL) return DEFAULT_STYLE;
  registerPmtiles();
  const site = new URL(withBasePath('/'), location.href).href;
  try {
    const res = await fetch(new URL(withBasePath(basemapStylePath(document.documentElement.lang)), location.href));
    if (!res.ok) return DEFAULT_STYLE;
    return resolveBasemapStyle(await res.text(), site);
  } catch {
    return DEFAULT_STYLE; // bez siete a bez uloženého štýlu – MapLibre ukáže chybu ako doteraz
  }
}

// pmtiles:// URL čítajú dlaždice priamo zo súboru .pmtiles cez HTTP Range – bez dlaždicového servera.
let pmtilesRegistered = false;
function registerPmtiles(): void {
  if (pmtilesRegistered) return;
  // metadata: true – TileJSON nesie aj atribúciu z archívu (licencie prvkov, T4-05), MapLibre ju dá do pätičky mapy
  maplibregl.addProtocol('pmtiles', new Protocol({ metadata: true }).tile);
  pmtilesRegistered = true;
}


export class MapLibreAdapter implements MapAdapter {
  readonly kind = 'maplibre' as const;
  private map: maplibregl.Map | null = null;
  private pending: LayerSpec[] = [];
  /** pohľad pred pripojením mapy (getView sa dá volať aj vtedy) */
  private initialView: { center: LngLat; zoom: number } = { center: [19.7, 48.7], zoom: 6.5 };
  // Vlastný príznak namiesto map.loaded(): to vráti false hneď po addSource (načítavajú sa dáta),
  // takže druhá vrstva by skončila v `pending` navždy – 'load' sa už znova nespustí.
  private styleReady = false;
  // písmo popisov nad podkladovou mapou: OpenFreeMap "liberty" má Noto Sans Bold, náš štýl písma Protomaps
  private labelFont = 'Noto Sans Bold';
  // vrstvy s bodmi, zhlukmi a trasami – klik na ne nie je „klik na voľnú mapu“ (onMapClick)
  private interactiveLayers: string[] = [];
  /** vrstvy MapLibre patriace k id z addLayer / skupine miest (setLayerVisible, T5-17) */
  private layerGroups = new Map<string, string[]>();
  /** vypnuté vrstvy – platí aj pre tie, ktoré sa pridajú neskôr */
  private hiddenLayers = new Set<string>();
  private clickHandlers = new Set<(id: string) => void>();
  private mapClickHandlers = new Set<(lngLat: LngLat) => void>();

  async mount(el: HTMLElement, opts: MapOptions): Promise<void> {
    this.initialView = { center: opts.center, zoom: opts.zoom };
    const style = opts.style ?? (await defaultStyle());
    this.labelFont = typeof style === 'string' ? 'Noto Sans Bold' : BASEMAP_FONT;
    return new Promise((resolve, reject) => {
      try {
        const map = new maplibregl.Map({
          container: el,
          style,
          center: opts.center,
          zoom: opts.zoom,
          attributionControl: { compact: true },
          // T4-14: názov mapy (canvas aria-label) a popisy tlačidiel v jazyku stránky – predvolene sú anglické
          locale: localeFor(opts),
        });
        map.addControl(new maplibregl.NavigationControl());
        this.map = map;
        map.on('load', () => {
          this.styleReady = true;
          this.pending.forEach((spec) => this.applyLayer(spec));
          this.pending = [];
          resolve();
        });
        map.on('click', (e) => {
          if (this.mapClickHandlers.size === 0) return;
          const layers = this.interactiveLayers.filter((id) => map.getLayer(id));
          if (layers.length && map.queryRenderedFeatures(e.point, { layers }).length) return;
          const lngLat: LngLat = [e.lngLat.lng, e.lngLat.lat];
          this.mapClickHandlers.forEach((cb) => cb(lngLat));
        });
        // Zlyhanie mapy = nenačítal sa štýl. Chyba jednej dlaždice (offline kúsok, ktorý návštevník ešte nevidel,
        // alebo výpadok siete) mapu nezhodí – MapLibre ju vynechá a zvyšok vykreslí. Predtým každá chyba pred
        // dokončením prvého vykreslenia (map.loaded() je false, kým sa sťahujú dlaždice) zrušila celú mapu (T5-09).
        let styleLoaded = false;
        map.once('style.load', () => {
          styleLoaded = true;
        });
        map.on('error', (e) => {
          if (!styleLoaded) reject(e.error);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  setView(center: LngLat, zoom: number): void {
    this.map?.jumpTo({ center, zoom });
  }

  addLayer(spec: LayerSpec): void {
    if (this.map && this.styleReady) this.applyLayer(spec);
    else this.pending.push(spec);
  }

  onPoiClick(cb: (id: string) => void): Unsubscribe {
    this.clickHandlers.add(cb);
    return () => this.clickHandlers.delete(cb);
  }

  onMapClick(cb: (lngLat: LngLat) => void): Unsubscribe {
    this.mapClickHandlers.add(cb);
    return () => this.mapClickHandlers.delete(cb);
  }

  setLayerData(id: string, data: FeatureCollection<PointFeature> | FeatureCollection<LineFeature>): void {
    const waiting = this.pending.find((p) => p.id === id);
    if (waiting && (waiting.kind === 'points' || waiting.kind === 'line')) {
      waiting.data = data as never;
      return;
    }
    (this.map?.getSource(id) as GeoJSONSource | undefined)?.setData(data as never);
  }

  getView(): { center: LngLat; zoom: number } {
    if (!this.map) return this.initialView;
    const c = this.map.getCenter();
    return { center: [c.lng, c.lat], zoom: this.map.getZoom() };
  }

  openPopup(lngLat: LngLat, content: HTMLElement, onClose: () => void): Unsubscribe | null {
    const map = this.map;
    if (!map) return null;
    // closeOnClick: false – klik do mapy (napr. posun) formulár nezavrie; fokus riadi komponent sám
    const popup = new maplibregl.Popup({ closeOnClick: false, focusAfterOpen: false, maxWidth: '22rem', className: 'map-form-popup' })
      .setLngLat(lngLat)
      .setDOMContent(content)
      .addTo(map);
    popup.on('close', onClose);
    return () => {
      popup.off('close', onClose);
      popup.remove();
    };
  }

  setLayerVisible(id: string, visible: boolean): void {
    if (visible) this.hiddenLayers.delete(id);
    else this.hiddenLayers.add(id);
    this.applyVisibility(id);
  }

  /** Nastaví viditeľnosť všetkých vrstiev MapLibre, ktoré patria k id (ak už na mape sú). */
  private applyVisibility(id: string): void {
    const map = this.map;
    if (!map) return;
    const visibility = this.hiddenLayers.has(id) ? 'none' : 'visible';
    for (const layer of this.layerGroups.get(id) ?? []) {
      if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', visibility);
    }
  }

  /** Zapamätá vrstvy MapLibre k id a hneď im nastaví viditeľnosť (vrstva mohla byť vypnutá ešte pred pridaním). */
  private registerLayers(id: string, layers: string[]): void {
    this.layerGroups.set(id, [...(this.layerGroups.get(id) ?? []), ...layers]);
    this.applyVisibility(id);
  }

  destroy(): void {
    this.layerGroups.clear();
    this.map?.remove();
    this.map = null;
    this.styleReady = false;
    this.interactiveLayers = [];
    this.clickHandlers.clear();
    this.mapClickHandlers.clear();
  }

  private applyLayer(spec: LayerSpec): void {
    const map = this.map;
    if (!map) return;
    if (spec.kind === 'tiles') {
      this.addTilesLayers(spec);
      return;
    }
    const cluster = spec.kind === 'points' ? resolveClusterOptions(spec.cluster) : null;
    map.addSource(spec.id, {
      type: 'geojson',
      data: spec.data as never,
      ...(cluster && { cluster: true, clusterRadius: cluster.radius, clusterMaxZoom: cluster.maxZoom }),
    });

    if (spec.kind === 'line') {
      // trasa vo farbe svojho značenia (kap. 4.6) s bielym lemom, aby bola čitateľná na každom podklade
      const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
      map.addLayer({ id: `${spec.id}-casing`, type: 'line', source: spec.id, layout, paint: { 'line-color': '#fff', 'line-width': 7 } });
      map.addLayer({ id: spec.id, type: 'line', source: spec.id, layout, paint: { 'line-color': spec.color, 'line-width': 4 } });
      this.interactiveLayers.push(spec.id);
      this.registerLayers(spec.id, [`${spec.id}-casing`, spec.id]);
      return;
    }

    if (cluster) this.addClusterLayers(spec.id, spec.color);

    map.addLayer({
      id: spec.id,
      type: 'circle',
      source: spec.id,
      // pri zlučovaní kreslí táto vrstva len samostatné body; zhluky majú vlastné vrstvy
      ...(cluster && { filter: ['!', ['has', 'point_count']] }),
      // UNESCO zastávka (⋆): väčší kruh s jantárovým okrajom
      paint: {
        'circle-radius': ['case', IS_UNESCO, 9, 7],
        'circle-color': ['coalesce', ['get', 'color'], spec.color],
        'circle-stroke-width': spec.stroke ? 3 : ['case', IS_UNESCO, 3, 2],
        // vlastné miesta (T5-15): biely bod s tmavým okrajom – nepletie sa s farbami skupín ani trás
        'circle-stroke-color': spec.stroke ?? ['case', IS_UNESCO, UNESCO_COLOR, '#fff'],
      },
    });
    this.interactiveLayers.push(spec.id);
    this.registerLayers(spec.id, cluster ? [spec.id, `${spec.id}-clusters`, `${spec.id}-cluster-count`] : [spec.id]);

    map.on('click', spec.id, (e) => {
      const props = e.features?.[0]?.properties as { id?: string; name?: string; label?: string } | undefined;
      if (!props) return;
      if (spec.popup !== false) new maplibregl.Popup().setLngLat(e.lngLat).setText(props.label ?? props.name ?? '').addTo(map);
      if (props.id) this.clickHandlers.forEach((cb) => cb(props.id as string));
    });
    map.on('mouseenter', spec.id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', spec.id, () => { map.getCanvas().style.cursor = ''; });
  }

  /**
   * Trasy a miesta z vlastných dlaždíc: čiara trasy vo farbe jej značenia (vlastnosť `colour`) s bielym lemom,
   * miesto ako kruh – vlajkové (tier 1) väčšie, UNESCO s jantárovým okrajom ako pri zastávkach.
   */
  private addTilesLayers(spec: TilesLayerSpec): void {
    const map = this.map;
    if (!map) return;
    registerPmtiles();
    map.addSource(spec.id, { type: 'vector', url: pmtilesSource(spec.url) });

    const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
    const pathsId = `${spec.id}-paths`;
    const drawPaths = spec.paths === undefined || spec.paths.length > 0;
    // len vybrané trasy (stránka miesta: trasy cez miesto), bez výberu všetky; z variantov podľa profilu
    // (T5-13) len jeden – inak by mala každá trasa štyri čiary cez seba
    const only = { filter: tilesPathsFilter(spec.paths) as maplibregl.FilterSpecification };
    if (drawPaths) {
      map.addLayer({ id: `${pathsId}-casing`, type: 'line', source: spec.id, 'source-layer': 'paths', layout, ...only,
        paint: { 'line-color': '#fff', 'line-width': 6 } });
      map.addLayer({ id: pathsId, type: 'line', source: spec.id, 'source-layer': 'paths', layout, ...only,
        paint: { 'line-color': ['coalesce', ['get', 'colour'], spec.color], 'line-width': 3 } });
    }
    // každá skupina miest je samostatná vrstva, aby sa dala na mape vypnúť (T5-18); spolu kreslia všetky miesta
    const groupLayers = POI_GROUPS.filter((g) => g.id === 'other' || g.categories.length > 0).map((g) => {
      const id = poiGroupLayerId(spec.id, g.id);
      map.addLayer({
        id,
        type: 'circle',
        source: spec.id,
        'source-layer': 'pois',
        filter: poiGroupFilter(g.id) as maplibregl.FilterSpecification,
        ...(spec.poisMinZoom !== undefined && { minzoom: spec.poisMinZoom }),
        paint: {
          'circle-radius': ['case', ['==', ['get', 'tier'], 1], 6, 4],
          // farba podľa skupiny kategórie (T3-10, lib/map/style.ts)
          'circle-color': g.color,
          'circle-stroke-width': ['case', IS_UNESCO, 3, 1.5],
          'circle-stroke-color': ['case', IS_UNESCO, UNESCO_COLOR, '#fff'],
        },
      });
      this.registerLayers(id, [id]);
      return id;
    });
    if (drawPaths) this.registerLayers(pathsId, [`${pathsId}-casing`, pathsId]);

    const tileLayers = drawPaths ? [pathsId, ...groupLayers] : groupLayers;
    this.interactiveLayers.push(...tileLayers);
    for (const id of tileLayers) {
      map.on('click', id, (e) => {
        const props = e.features?.[0]?.properties as { slug?: string; name_sk?: string; name_en?: string } | undefined;
        if (!props) return;
        const lang = document.documentElement.lang === 'en' ? 'en' : 'sk';
        const name = (lang === 'en' ? props.name_en : props.name_sk) ?? props.name_sk ?? '';
        new maplibregl.Popup().setLngLat(e.lngLat).setText(name).addTo(map);
        if (id !== pathsId && props.slug) this.clickHandlers.forEach((cb) => cb(props.slug as string));
      });
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    }
  }

  /** Zhluk = kruh veľkosti podľa počtu bodov + číslo; klik priblíži mapu, kým sa zhluk nerozpadne. */
  private addClusterLayers(sourceId: string, color: string): void {
    const map = this.map;
    if (!map) return;
    const clustersId = `${sourceId}-clusters`;

    map.addLayer({
      id: clustersId,
      type: 'circle',
      source: sourceId,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': color,
        'circle-radius': ['step', ['get', 'point_count'], 14, 10, 18, 50, 24],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#fff',
      },
    });
    map.addLayer({
      id: `${sourceId}-cluster-count`,
      type: 'symbol',
      source: sourceId,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        // písmo musí existovať v glyphs aktuálneho štýlu (náš /map/fonts alebo OpenFreeMap)
        'text-font': [this.labelFont],
        'text-size': 13,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#fff' },
    });

    this.interactiveLayers.push(clustersId);
    map.on('click', clustersId, async (e) => {
      const feature = e.features?.[0];
      const clusterId = feature?.properties?.cluster_id as number | undefined;
      const source = map.getSource<GeoJSONSource>(sourceId);
      if (!feature || clusterId === undefined || !source) return;
      const zoom = await source.getClusterExpansionZoom(clusterId);
      const center = (feature.geometry as GeoJSON.Point).coordinates as LngLat;
      map.easeTo({ center, zoom });
    });
    map.on('mouseenter', clustersId, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', clustersId, () => { map.getCanvas().style.cursor = ''; });
  }
}

// MapAdapter – šev medzi UI a mapovou knižnicou (ADR-0003, listing 5.1 dokumentácie).
// Stránky a komponenty importujú LEN tieto typy a createMap(), nikdy nie maplibre-gl priamo.

export type LngLat = [lon: number, lat: number];

export type PointFeature = {
  type: 'Feature';
  /**
   * `unesco` = zastávka ⋆ zo Zoznamu svetového dedičstva (kap. 4.6) – kreslí sa zvýraznená.
   * `color` = farba bodu podľa skupiny kategórie (T3-10); bez nej sa použije farba vrstvy.
   */
  properties: { id: string; name: string; label?: string; unesco?: boolean; color?: string };
  geometry: { type: 'Point'; coordinates: LngLat };
};

export type LineFeature = {
  type: 'Feature';
  properties: { id: string; name: string };
  geometry: { type: 'LineString'; coordinates: LngLat[] };
};

/** Okraj UNESCO zastávky – rovnaký v MapLibre aj v statickom náhľade (= --color-focus). */
export const UNESCO_COLOR = '#ffb300';

export type FeatureCollection<F> = { type: 'FeatureCollection'; features: F[] };

/**
 * Zlučovanie blízkych bodov pri oddialení (T2-02). `true` = predvolené nastavenia (CLUSTER_DEFAULTS
 * v cluster.ts); `radius` je v pixeloch, `maxZoom` je posledný zoom, na ktorom sa ešte zlučuje.
 */
export type ClusterSpec = boolean | { radius?: number; maxZoom?: number };

/**
 * Vlastné vektorové dlaždice PMTiles (T3-09, ADR-0003) s vrstvami `paths` (čiary trás vo farbe `colour`)
 * a `pois` (miesta, `tier` 1–3, `unesco`). `url` je cesta k súboru .pmtiles na tom istom webe.
 * Vlastnosti prvkov sú rovnaké ako v marts.mart_tiles (migrácia 010).
 */
export type TilesLayerSpec = {
  id: string;
  kind: 'tiles';
  url: string;
  color: string;
  /**
   * Ktoré trasy z vrstvy `paths` kresliť (slugy, T4-03). Bez hodnoty všetky (úvodná mapa); `[]` žiadnu –
   * stránka trasy kreslí svoju čiaru sama a cudzie trasy bez legendy by mýlili.
   */
  paths?: readonly string[];
  /**
   * Od akého zoomu kresliť miesta z vrstvy `pois`. Bez hodnoty od najmenšieho (úvodná mapa); na stránkach
   * trás a miest až po priblížení, aby v prehľade neboli vlajkové miesta z celého Slovenska.
   */
  poisMinZoom?: number;
};

/**
 * Body. `popup: false` = klik na bod neotvorí bublinu s názvom (vlastné miesta majú vlastnú, T5-15);
 * `stroke` = farba okraja bodu namiesto bielej (vlastné miesta: biely bod s tmavým okrajom, T5-15).
 */
export type PointsLayerSpec = {
  id: string;
  kind: 'points';
  color: string;
  data: FeatureCollection<PointFeature> | string;
  cluster?: ClusterSpec;
  popup?: boolean;
  stroke?: string;
};

export type LayerSpec =
  | PointsLayerSpec
  | { id: string; kind: 'line'; color: string; data: FeatureCollection<LineFeature> }
  | TilesLayerSpec;

export type MapOptions = {
  center: LngLat;
  zoom: number;
  /** URL štýlu podkladovej mapy (MapLibre). Static adapter ho ignoruje. */
  style?: string;
  /** Prístupný názov mapy v jazyku stránky, napr. „Mapa trasy Cesta Márie“ (T4-14). */
  label?: string;
  /** Texty ovládacích prvkov mapy v jazyku stránky (MapLibre ich inak má po anglicky, T4-14). */
  ui?: MapUiTexts;
};

/** Popisy tlačidiel a prvkov MapLibre (zoom, sever, atribúcia, zatvorenie popupu). */
export type MapUiTexts = { zoomIn: string; zoomOut: string; resetBearing: string; attribution: string; closePopup: string };

export type Unsubscribe = () => void;

export interface MapAdapter {
  /** Názov implementácie – pre testy a data-atribút v DOM. */
  readonly kind: 'maplibre' | 'static' | 'fake';
  mount(el: HTMLElement, opts: MapOptions): Promise<void>;
  setView(center: LngLat, zoom: number): void;
  addLayer(spec: LayerSpec): void;
  onPoiClick(cb: (id: string) => void): Unsubscribe;
  /**
   * Klik na voľné miesto mapy (nie na bod ani trasu) so súradnicami [lon, lat] (T4-22).
   * Príprava na „pridať vlastné miesto“ a výber štartu trasy. Klik na bod ide len do onPoiClick.
   */
  onMapClick(cb: (lngLat: LngLat) => void): Unsubscribe;
  /**
   * Nové dáta pre vrstvu bodov alebo čiar pridanú cez addLayer (T5-15: vlastné miesta pribúdajú a miznú;
   * T5-14: čiara trasy pre iný profil – pešo, bicykel, auto).
   */
  setLayerData(id: string, data: FeatureCollection<PointFeature> | FeatureCollection<LineFeature>): void;
  /** Aktuálny stred a zoom (T5-15: „Pridať sem“ pridá miesto do stredu mapy, Premenovať posunie mapu k miestu). */
  getView(): { center: LngLat; zoom: number };
  /**
   * Bublina na mape pri súradniciach s vlastným obsahom (T5-15: formulár vlastného miesta na širokej obrazovke).
   * `onClose` sa zavolá, keď ju zavrie používateľ (krížik). Vráti funkciu na zatvorenie z kódu – tá `onClose`
   * nevolá; `null`, keď adaptér bublinu nevie (statický náhľad) – komponent vtedy ukáže formulár pod mapou.
   */
  openPopup(lngLat: LngLat, content: HTMLElement, onClose: () => void): Unsubscribe | null;
  /**
   * Zapne alebo vypne vrstvu (T5-17): `id` z addLayer (s jej zhlukmi a lemom), alebo skupinu miest z dlaždíc
   * `poiGroupLayerId(id dlaždíc, skupina)`. Platí aj pre vrstvu, ktorá ešte nie je pridaná (nastaví sa pri addLayer).
   */
  setLayerVisible(id: string, visible: boolean): void;
  destroy(): void;
}

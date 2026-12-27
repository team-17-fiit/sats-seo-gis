// Statický náhľad bez WebGL a bez externých dlaždíc: body a línie ako inline SVG.
// Použije sa na zariadeniach bez WebGL alebo pri "šetrení dát". Rozmery dáva kontajner -> CLS = 0.
import { clusterPoints, resolveClusterOptions, type Cluster, type ScreenPoint } from './cluster';
import {
  UNESCO_COLOR, type FeatureCollection, type LayerSpec, type LngLat, type MapAdapter, type MapOptions, type PointFeature,
  type LineFeature, type PointsLayerSpec, type Unsubscribe,
} from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WIDTH = 1000;
const HEIGHT = 600;

/** Lineárna projekcia lon/lat do súradníc SVG pre danú obálku (dostatočné pre územie SR). */
export function project([lon, lat]: LngLat, bounds: [LngLat, LngLat], w = WIDTH, h = HEIGHT): [number, number] {
  const [[minLon, minLat], [maxLon, maxLat]] = bounds;
  const x = ((lon - minLon) / (maxLon - minLon || 1)) * w;
  const y = h - ((lat - minLat) / (maxLat - minLat || 1)) * h;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

/** Opak `project`: súradnice SVG (viewBox) späť na lon/lat – pre klik na mapu (T4-22). */
export function unproject([x, y]: [number, number], bounds: [LngLat, LngLat], w = WIDTH, h = HEIGHT): LngLat {
  const [[minLon, minLat], [maxLon, maxLat]] = bounds;
  const lon = minLon + (x / w) * (maxLon - minLon);
  const lat = minLat + ((h - y) / h) * (maxLat - minLat);
  return [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];
}

/** Obálka Slovenska s malým okrajom – default, keď vrstvy nemajú vlastné dáta. */
export const SK_BOUNDS: [LngLat, LngLat] = [[16.7, 47.6], [22.7, 49.7]];

export class StaticImageAdapter implements MapAdapter {
  readonly kind = 'static' as const;
  private svg: SVGSVGElement | null = null;
  private handlers = new Set<(id: string) => void>();
  private mapHandlers = new Set<(lngLat: LngLat) => void>();
  private bounds: [LngLat, LngLat] = SK_BOUNDS;
  private view: { center: LngLat; zoom: number } = { center: [19.7, 48.7], zoom: 6.5 };
  /** vrstvy bodov (každá vo vlastnej <g data-layer>), aby ich setLayerData vedel prekresliť (T5-15) */
  private pointLayers = new Map<string, { spec: PointsLayerSpec; g: SVGGElement }>();
  /** vrstvy čiar (každá vo vlastnej <g data-layer>), aby ich setLayerData vedel prekresliť (T5-14) */
  private lineLayers = new Map<string, { spec: Extract<LayerSpec, { kind: 'line' }>; g: SVGGElement }>();
  /** vypnuté vrstvy (T5-17) – vrstvy dlaždíc statický náhľad nekreslí, takže tie len zapamätá */
  private hidden = new Set<string>();

  async mount(el: HTMLElement, opts: MapOptions): Promise<void> {
    this.view = { center: opts.center, zoom: opts.zoom };
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
    svg.setAttribute('role', 'img');
    // názov v jazyku stránky (MapLoader ho posiela v opts.label), inak by EN stránka čítala po slovensky
    svg.setAttribute('aria-label', opts.label || 'Mapa');
    svg.setAttribute('class', 'static-map');
    // klik na pozadie (nie na bod, zhluk ani trasu) -> súradnice cez inverznú maticu SVG, zohľadní aj okraje viewBoxu
    svg.addEventListener('click', (e) => {
      if (e.target !== svg || this.mapHandlers.size === 0) return;
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
      const lngLat = unproject([p.x, p.y], this.bounds);
      this.mapHandlers.forEach((cb) => cb(lngLat));
    });
    el.appendChild(svg);
    this.svg = svg;
  }

  setView(_center: LngLat, _zoom: number): void {
    // statický náhľad vždy ukazuje celé územie
  }

  addLayer(spec: LayerSpec): void {
    // vektorové dlaždice bez WebGL nekreslíme; URL dáta static adapter nesťahuje
    if (!this.svg || spec.kind === 'tiles' || typeof spec.data === 'string') return;
    if (spec.kind === 'line') {
      // čiary vo vlastnej <g>, aby ich setLayerData vedel prekresliť (T5-14: profil trasy) a setLayerVisible skryť
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('data-layer', spec.id);
      if (this.hidden.has(spec.id)) g.setAttribute('display', 'none');
      this.svg.appendChild(g);
      this.lineLayers.set(spec.id, { spec, g });
      this.drawLines(g, spec);
      return;
    }
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('data-layer', spec.id);
    if (this.hidden.has(spec.id)) g.setAttribute('display', 'none');
    this.svg.appendChild(g);
    this.pointLayers.set(spec.id, { spec, g });
    this.drawPoints(g, spec);
  }

  /** Čiary vrstvy ako polyline v jej <g>. */
  private drawLines(g: SVGGElement, spec: Extract<LayerSpec, { kind: 'line' }>): void {
    for (const f of spec.data.features) {
      const pts = f.geometry.coordinates.map((c) => project(c, this.bounds).join(',')).join(' ');
      const line = document.createElementNS(SVG_NS, 'polyline');
      line.setAttribute('points', pts);
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', spec.color);
      line.setAttribute('stroke-width', '4');
      g.appendChild(line);
    }
  }

  setLayerData(id: string, data: FeatureCollection<PointFeature> | FeatureCollection<LineFeature>): void {
    const lines = this.lineLayers.get(id);
    if (lines) {
      lines.spec = { ...lines.spec, data: data as FeatureCollection<LineFeature> };
      lines.g.replaceChildren();
      this.drawLines(lines.g, lines.spec);
      return;
    }
    const layer = this.pointLayers.get(id);
    if (!layer) return;
    layer.spec = { ...layer.spec, data: data as FeatureCollection<PointFeature> };
    layer.g.replaceChildren();
    this.drawPoints(layer.g, layer.spec);
  }

  setLayerVisible(id: string, visible: boolean): void {
    if (visible) this.hidden.delete(id);
    else this.hidden.add(id);
    const g = (this.pointLayers.get(id) ?? this.lineLayers.get(id))?.g;
    if (!g) return;
    if (visible) g.removeAttribute('display');
    else g.setAttribute('display', 'none');
  }

  getView(): { center: LngLat; zoom: number } {
    // statický náhľad sa neposúva – stred je ten, s ktorým sa mapa pripojila
    return this.view;
  }

  openPopup(): null {
    // bublinu statický náhľad nemá; formulár vlastného miesta sa ukáže pod mapou (T5-15)
    return null;
  }

  private drawPoints(target: SVGGElement, spec: PointsLayerSpec): void {
    const points: ScreenPoint[] = (spec.data as FeatureCollection<PointFeature>).features.map((f) => {
      const [x, y] = project(f.geometry.coordinates, this.bounds);
      return { id: f.properties.id, x, y, label: f.properties.label ?? f.properties.name, unesco: f.properties.unesco, color: f.properties.color };
    });
    // Polomer v jednotkách viewBoxu (1000 × 600) ≈ pixely pri bežnej šírke mapy.
    const cluster = resolveClusterOptions(spec.cluster);
    const groups = cluster ? clusterPoints(points, cluster.radius) : points.map((p) => ({ ...p, count: 1, members: [p] }));

    for (const g of groups) {
      if (g.count === 1) this.drawPoint(target, g.members[0], g.members[0].color ?? spec.color, spec.stroke);
      else this.drawCluster(target, g, spec.color);
    }
  }

  private drawPoint(svg: SVGElement, p: ScreenPoint, color: string, stroke?: string): void {
    const dot = circle(p.x, p.y, p.unesco ? 11 : 9, color);
    if (stroke) {
      dot.setAttribute('stroke', stroke);
      dot.setAttribute('stroke-width', '3');
    }
    if (p.unesco) {
      // UNESCO zastávka (⋆): rovnaký jantárový okraj ako v MapLibre
      dot.setAttribute('stroke', UNESCO_COLOR);
      dot.setAttribute('stroke-width', '3');
      dot.setAttribute('data-unesco', 'true');
    }
    dot.setAttribute('data-id', p.id);
    dot.appendChild(title(p.label));
    dot.addEventListener('click', () => this.handlers.forEach((cb) => cb(p.id)));
    svg.appendChild(dot);
  }

  /** Zhluk: väčší kruh s počtom bodov; názvy sú v <title>. Statický náhľad nemá zoom, preto zhluk nie je klikateľný. */
  private drawCluster(svg: SVGElement, c: Cluster, color: string): void {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('data-cluster-count', String(c.count));
    g.appendChild(title(c.members.map((m) => m.label).join(', ')));
    g.appendChild(circle(c.x, c.y, c.count < 10 ? 16 : 20, color));
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', String(c.x));
    text.setAttribute('y', String(c.y));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('fill', '#fff');
    text.setAttribute('font-size', '15');
    text.setAttribute('font-weight', 'bold');
    text.textContent = String(c.count);
    g.appendChild(text);
    svg.appendChild(g);
  }

  onPoiClick(cb: (id: string) => void): Unsubscribe {
    this.handlers.add(cb);
    return () => this.handlers.delete(cb);
  }

  onMapClick(cb: (lngLat: LngLat) => void): Unsubscribe {
    this.mapHandlers.add(cb);
    return () => this.mapHandlers.delete(cb);
  }

  destroy(): void {
    this.pointLayers.clear();
    this.svg?.remove();
    this.svg = null;
    this.handlers.clear();
    this.mapHandlers.clear();
  }
}

function circle(x: number, y: number, r: number, color: string): SVGCircleElement {
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('cx', String(x));
  c.setAttribute('cy', String(y));
  c.setAttribute('r', String(r));
  c.setAttribute('fill', color);
  c.setAttribute('stroke', '#fff');
  c.setAttribute('stroke-width', '2');
  return c;
}

function title(text: string): SVGTitleElement {
  const t = document.createElementNS(SVG_NS, 'title');
  t.textContent = text;
  return t;
}

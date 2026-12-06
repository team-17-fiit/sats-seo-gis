'use client';
// Kontajner mapy s pevnou výškou (bez layout shiftu) a tlačidlom, ktoré mapu načíta až na požiadanie.
// Mapu kreslí výhradne cez MapAdapter (ADR-0003) – komponent nevie, či je to MapLibre alebo statický náhľad.
// Kontrakt pre E2E testy: tlačidlo "Zobraziť interaktívnu mapu", #map canvas, #map[data-ready="true"].
// Prístupnosť (T4-14): tlačidlo počas načítania ostane fokusovateľné (aria-disabled), po načítaní prejde fokus
// do mapy (canvas MapLibre sa ovláda šípkami a +/−) a stav sa ohlási čítačke; pri chybe sa fokus vráti na tlačidlo.
import { useEffect, useRef, useState } from 'react';
import type { FeatureCollection, LayerSpec, LineFeature, LngLat, MapAdapter, MapUiTexts } from '@/lib/map';

type Status = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Čiara trasy môže prísť ako URL (`dataUrl`) – stiahne sa až po kliknutí na mapu, nie je v HTML
 * (T3-14: geometria trasy zväčšovala HTML stránky až na 170 kB). Adaptéry dostanú vždy hotové dáta.
 */
export type LineLayerFromUrl = Omit<Extract<LayerSpec, { kind: 'line' }>, 'data'> & { dataUrl: string };
export type LoaderLayer = LayerSpec | LineLayerFromUrl;

async function resolveLayer(l: LoaderLayer): Promise<LayerSpec> {
  if (!('dataUrl' in l)) return l;
  const res = await fetch(l.dataUrl);
  if (!res.ok) throw new Error(`${l.dataUrl}: HTTP ${res.status}`);
  const { dataUrl: _url, ...rest } = l;
  return { ...rest, data: (await res.json()) as FeatureCollection<LineFeature> };
}

type Props = {
  layers: LoaderLayer[];
  center?: LngLat;
  zoom?: number;
  label?: string;
  /** Texty tlačidla v jazyku stránky (T2-14). Posielajú sa ako props, aby slovník nebol v JS bundli. */
  texts?: MapTexts;
  /** Položky legendy: farba trasy + názov; `unesco` = značka UNESCO zastávky (⋆). */
  legend?: LegendItem[];
};

export type MapTexts = {
  load: string;
  loading: string;
  error: string;
  legend: string;
  /** ohlásenie po načítaní interaktívnej mapy / statického náhľadu (T4-14) */
  ready?: string;
  readyStatic?: string;
  /** popisy ovládania MapLibre v jazyku stránky (T4-14) */
  ui?: MapUiTexts;
};
/** `kind`: 'line' = trasa (predvolené), 'point' = bod miesta alebo vrcholu; `unesco` = značka UNESCO (⋆). */
export type LegendItem = { label: string; color: string; unesco?: boolean; kind?: 'line' | 'point' };

const SK_TEXTS: MapTexts = {
  load: 'Zobraziť interaktívnu mapu',
  loading: 'Načítavam mapu…',
  error: 'Mapu sa nepodarilo načítať – skúsiť znova',
  legend: 'Legenda',
};

export default function MapLoader({ layers, center = [19.7, 48.7], zoom = 6.5, label = 'Mapa', texts = SK_TEXTS, legend = [] }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapAdapter | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [kind, setKind] = useState<string>();
  const [announce, setAnnounce] = useState('');
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** fokus bol na tlačidle mapy – len vtedy ho po načítaní presúvame (nekradneme ho inam) */
  const hadFocus = useRef(false);

  useEffect(() => {
    setHydrated(true); // tlačidlo je do hydratácie vypnuté, aby klik nepadol "do prázdna"
    return () => {
      mapRef.current?.destroy();
      mapRef.current = null;
    };
  }, []);

  async function load() {
    if (!boxRef.current || status === 'loading') return;
    hadFocus.current = document.activeElement === buttonRef.current;
    setStatus('loading');
    setAnnounce(texts.loading);
    try {
      const { createMap } = await import('@/lib/map/createMap');
      // knižnica mapy a dáta vrstiev sa sťahujú súbežne
      const [map, resolved] = await Promise.all([createMap(), Promise.all(layers.map(resolveLayer))]);
      mapRef.current = map;
      setKind(map.kind);
      await map.mount(boxRef.current, { center, zoom, label, ui: texts.ui });
      resolved.forEach((l) => map.addLayer(l));
      setStatus('ready');
      setAnnounce((map.kind === 'static' ? texts.readyStatic : texts.ready) ?? '');
    } catch (err) {
      // napr. výpadok siete pri sťahovaní štýlu: vráť tlačidlo, nech sa dá skúsiť znova
      console.warn('Mapu sa nepodarilo načítať:', err);
      mapRef.current?.destroy();
      mapRef.current = null;
      setStatus('error');
      setAnnounce(texts.error);
    }
  }

  // fokus po načítaní: tlačidlo zmizlo, bez toho by fokus spadol na <body> (WCAG 2.4.3)
  useEffect(() => {
    if (!hadFocus.current) return;
    if (status === 'ready') {
      const target = boxRef.current?.querySelector<HTMLElement>('canvas[tabindex]') ?? boxRef.current;
      target?.focus({ preventScroll: true });
      hadFocus.current = false;
    } else if (status === 'error') {
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [status]);

  const showButton = status !== 'ready';
  const text =
    status === 'loading' ? texts.loading
    : status === 'error' ? texts.error
    : texts.load;

  return (
    <>
      <div
        id="map"
        ref={boxRef}
        className="map-box"
        // role=group: aria-label na obyčajnom div-e čítačky ignorujú (T4-14); tabIndex=-1 pre fokus statického náhľadu
        role="group"
        aria-label={label}
        tabIndex={-1}
        data-ready={status === 'ready' ? 'true' : undefined}
        data-adapter={kind}
      >
        {showButton && (
          <button
            id="load-map"
            ref={buttonRef}
            type="button"
            onClick={load}
            disabled={!hydrated}
            aria-disabled={status === 'loading' || undefined}
          >
            {text}
          </button>
        )}
      </div>
      {/* stav mapy pre čítačku; aria-live, nie role=status – na stránke už je hlásenie tlačidla Zdieľať */}
      <p className="visually-hidden" aria-live="polite" id="map-status">{announce}</p>
      {/* Legenda (obr. Z-H.8) je v HTML už pri builde – nič sa neposúva, platí pre MapLibre aj statický náhľad. */}
      {legend.length > 0 && (
        <ul className="map-legend" id="map-legend" aria-label={texts.legend}>
          {legend.map((it) => (
            <li key={it.label}>
              <span
                className={it.unesco ? 'map-legend-unesco' : it.kind === 'point' ? 'map-legend-point' : 'map-legend-line'}
                style={{ background: it.color }}
                aria-hidden="true"
              />
              {it.label}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

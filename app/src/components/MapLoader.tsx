'use client';
// Kontajner mapy s pevnou výškou (bez layout shiftu) a tlačidlom, ktoré mapu načíta až na požiadanie.
// Mapu kreslí výhradne cez MapAdapter (ADR-0003) – komponent nevie, či je to MapLibre alebo statický náhľad.
// Kontrakt pre E2E testy: tlačidlo "Zobraziť interaktívnu mapu", #map canvas, #map[data-ready="true"].
// Prístupnosť (T4-14): tlačidlo počas načítania ostane fokusovateľné (aria-disabled), po načítaní prejde fokus
// do mapy (canvas MapLibre sa ovláda šípkami a +/−) a stav sa ohlási čítačke; pri chybe sa fokus vráti na tlačidlo.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FeatureCollection, LayerSpec, LineFeature, LngLat, MapAdapter, MapUiTexts } from '@/lib/map';
import { hiddenSearch, initialHidden, saveHidden } from '@/lib/layerToggle';
import { profileFromSearch, profileSearch } from '@/lib/trailProfile';
import type { Profile } from '@/lib/paths';
import { hasSharedPlaces, loadPlaces } from '@/lib/myPlaces';
import { fill } from '@/lib/plural';
import type { MyPlacesTexts } from './MyPlaces';

// Moje miesta (T5-15) sa sťahujú až po kliknutí na „Pridať miesto“, alebo po načítaní mapy, keď sú miesta uložené
// či v odkaze (T5-16) – nie sú v úvodnom JS stránky ani v JS mapy
// (rozpočet „MapLibre pridal ≤ 215 kB“ v budgets.spec.js). Dovtedy je v rohu mapy len tlačidlo nižšie.
const MyPlaces = lazy(() => import('./MyPlaces'));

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
  /**
   * Vrstvy, ktoré si návštevník môže zapnúť a vypnúť (T5-18) – checkboxy pod legendou. `id` je id pre
   * MapAdapter.setLayerVisible (vrstva z `layers` alebo skupina miest z dlaždíc, poiGroupLayerId).
   */
  toggles?: LegendItem[];
  /**
   * Prepínač profilu trasy (T5-14): ktorá vrstva čiar sa prepína a možnosti s URL čiary, dĺžkou a časom
   * (texty hotové zo servera). Bez neho sa prepínač nezobrazí.
   */
  profiles?: ProfileSwitch;
  /** Mapa je pripravená a vrstvy pridané (T5-23: plánovač si zaregistruje klik do mapy a prekresľuje trasu). */
  onReady?: (map: MapAdapter) => void;
};

export type ProfileOption = { id: Profile; label: string; dataUrl: string; facts: string };
export type ProfileSwitch = { layerId: string; title: string; note: string; options: ProfileOption[] };

export type MapTexts = {
  load: string;
  loading: string;
  error: string;
  legend: string;
  /** nadpis prepínačov vrstiev (T5-18) */
  toggles?: string;
  /** ohlásenie po načítaní interaktívnej mapy / statického náhľadu (T4-14) */
  ready?: string;
  readyStatic?: string;
  /** popisy ovládania MapLibre v jazyku stránky (T4-14) */
  ui?: MapUiTexts;
  /** texty vlastných miest (T5-15); bez nich mapa pridávanie miest neponúka */
  myPlaces?: MyPlacesTexts;
};
/** `kind`: 'line' = trasa (predvolené), 'point' = bod miesta alebo vrcholu; `unesco` = značka UNESCO (⋆). */
export type LegendItem = { label: string; color: string; unesco?: boolean; kind?: 'line' | 'point'; /** id vrstvy prepínača (T5-18) */ id?: string };

const SK_TEXTS: MapTexts = {
  load: 'Zobraziť interaktívnu mapu',
  loading: 'Načítavam mapu…',
  error: 'Mapu sa nepodarilo načítať – skúsiť znova',
  legend: 'Legenda',
};

export default function MapLoader({ layers, center = [19.7, 48.7], zoom = 6.5, label = 'Mapa', texts = SK_TEXTS, legend = [], toggles = [], profiles, onReady }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  /** vypnuté vrstvy (T5-18); kým sa nenačíta voľba z odkazu/prehliadača, je všetko zapnuté (rovnako ako HTML z buildu) */
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;
  const toggleIds = toggles.map((it) => it.id ?? it.label).join('|');
  /** zvolený profil trasy (T5-14); HTML z buildu ukazuje pešo, voľba z odkazu sa načíta po hydratácii */
  const [profile, setProfile] = useState<Profile>('foot');
  const profileRef = useRef(profile);
  profileRef.current = profile;
  /** už stiahnuté čiary profilov – druhé prepnutie na ten istý profil nič nesťahuje */
  const profileData = useRef(new Map<Profile, LayerSpec>());
  const profileIds = profiles?.options.map((o) => o.id).join('|') ?? '';
  const mapRef = useRef<MapAdapter | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [kind, setKind] = useState<string>();
  const [announce, setAnnounce] = useState('');
  /** Moje miesta: 'off' = len tlačidlo, 'loading' = komponent sa sťahuje, 'on' = komponent je pripojený */
  const [myPlaces, setMyPlaces] = useState<'off' | 'loading' | 'on'>('off');
  const [savedPlaces, setSavedPlaces] = useState(0);
  const [fromLink, setFromLink] = useState(false);
  const [showPlaces, setShowPlaces] = useState(false);
  /** klik do mapy počas sťahovania komponentu MyPlaces – nestratí sa, komponent z neho vytvorí miesto */
  const pendingClick = useRef<LngLat | null>(null);
  const offPendingClick = useRef<(() => void) | null>(null);

  function startMyPlaces() {
    if (myPlaces !== 'off') return;
    offPendingClick.current = mapRef.current?.onMapClick((lngLat) => { pendingClick.current = lngLat; }) ?? null;
    setMyPlaces('loading');
  }

  function myPlacesReady() {
    offPendingClick.current?.();
    offPendingClick.current = null;
    setMyPlaces('on');
  }

  function takePendingClick(): LngLat | null {
    const lngLat = pendingClick.current;
    pendingClick.current = null;
    return lngLat;
  }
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

  useEffect(() => {
    if (!toggleIds) return;
    setHidden(initialHidden(window.location.search, toggleIds.split('|')));
  }, [toggleIds]);

  useEffect(() => {
    if (!profileIds) return;
    setProfile(profileFromSearch(window.location.search, profileIds.split('|') as Profile[]));
  }, [profileIds]);

  /** Spec vrstvy čiary pre profil – z URL profilu (stiahne sa raz). */
  async function profileLayer(id: Profile): Promise<LayerSpec | null> {
    const option = profiles?.options.find((o) => o.id === id);
    const base = layers.find((l) => l.id === profiles?.layerId);
    if (!option || !base || base.kind !== 'line') return null;
    const cached = profileData.current.get(id);
    if (cached) return cached;
    const spec = await resolveLayer({ ...base, dataUrl: option.dataUrl } as Parameters<typeof resolveLayer>[0]);
    profileData.current.set(id, spec);
    return spec;
  }

  async function changeProfile(id: Profile) {
    setProfile(id);
    const { pathname, search, hash } = window.location;
    window.history.replaceState(window.history.state, '', pathname + profileSearch(id, search) + hash);
    const option = profiles?.options.find((o) => o.id === id);
    const map = mapRef.current;
    if (!map || !profiles || !option) return;
    try {
      const spec = await profileLayer(id);
      // medzitým mohol návštevník zvoliť iný profil – staršia odpoveď čiaru neprepíše
      if (spec && spec.kind === 'line' && profileRef.current === id) map.setLayerData(profiles.layerId, spec.data);
      setAnnounce(`${option.label}: ${option.facts}`);
    } catch {
      // bez siete (offline) ostane čiara doterajšieho profilu; dĺžka a čas sa ukážu aj tak
    }
  }

  function setVisible(id: string, visible: boolean) {
    const next = new Set(hiddenRef.current);
    if (visible) next.delete(id);
    else next.add(id);
    setHidden(next);
    saveHidden(next);
    const { pathname, search, hash } = window.location;
    window.history.replaceState(window.history.state, '', pathname + hiddenSearch(next, search) + hash);
    mapRef.current?.setLayerVisible(id, visible);
  }

  async function load() {
    if (!boxRef.current || status === 'loading') return;
    hadFocus.current = document.activeElement === buttonRef.current;
    setStatus('loading');
    setAnnounce(texts.loading);
    try {
      const { createMap } = await import('@/lib/map/createMap');
      // knižnica mapy a dáta vrstiev sa sťahujú súbežne
      // T5-14: čiara trasy hneď pre profil z odkazu, nie najprv pešo
      const withProfile = layers.map((l) => {
        const option = profiles?.options.find((o) => o.id === profileRef.current);
        return l.id === profiles?.layerId && option && 'dataUrl' in l ? { ...l, dataUrl: option.dataUrl } : l;
      });
      const [map, resolved] = await Promise.all([createMap(), Promise.all(withProfile.map(resolveLayer))]);
      mapRef.current = map;
      setKind(map.kind);
      await map.mount(boxRef.current, { center, zoom, label, ui: texts.ui });
      // vypnuté vrstvy pred pridaním – mapa ich hneď nakreslí skryté (T5-18)
      hiddenRef.current.forEach((id) => map.setLayerVisible(id, false));
      resolved.forEach((l) => map.addLayer(l));
      onReady?.(map);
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

  useEffect(() => {
    if (!texts.myPlaces) return;
    setSavedPlaces(loadPlaces(texts.myPlaces.defaultName).length);
    setFromLink(hasSharedPlaces(window.location.search));
  }, [texts.myPlaces]);

  useEffect(() => {
    if (fromLink && status === 'idle') void load();
  });

  useEffect(() => {
    if (status !== 'ready' || !texts.myPlaces || myPlaces !== 'off' || (!fromLink && savedPlaces === 0)) return;
    setShowPlaces(true);
    setMyPlaces('loading');
    if (fromLink) boxRef.current?.scrollIntoView({ block: 'center' });
  }, [status, myPlaces, fromLink, savedPlaces, texts.myPlaces]);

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
        {showButton && texts.myPlaces && savedPlaces > 0 && (
          <p className="my-places-saved">{fill(texts.myPlaces.saved, { count: savedPlaces })}</p>
        )}
        {/* tlačidlo „Pridať miesto“, kým sa komponent MyPlaces nestiahne; ten potom ukáže vlastné na tom istom mieste */}
        {status === 'ready' && texts.myPlaces && myPlaces !== 'on' && (
          <div className="my-places-tools">
            <button
              type="button"
              className="map-tool-btn"
              aria-pressed="false"
              aria-disabled={myPlaces === 'loading' || undefined}
              onClick={startMyPlaces}
            >
              <span aria-hidden="true">+ </span>{texts.myPlaces.add}
            </button>
          </div>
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
      {/* T5-14: profil trasy – rádiové tlačidlá sú v HTML z buildu, dĺžka a čas sa menia aj bez načítanej mapy */}
      {profiles && profiles.options.length > 1 && (
        <fieldset className="map-profile" id="map-profile">
          <legend>{profiles.title}</legend>
          {profiles.options.map((o) => (
            <label key={o.id}>
              <input type="radio" name="trail-profile" value={o.id} checked={profile === o.id} onChange={() => changeProfile(o.id)} />
              {o.label}
            </label>
          ))}
          <p className="map-profile-facts" id="map-profile-facts">
            {profiles.options.find((o) => o.id === profile)?.facts}
          </p>
          <p className="note">{profiles.note}</p>
        </fieldset>
      )}
      {/* T5-18: prepínače vrstiev – checkboxy sú v HTML už pri builde, fungujú pred načítaním mapy aj po ňom */}
      {toggles.length > 0 && (
        <fieldset className="map-toggles" id="map-toggles">
          <legend>{texts.toggles ?? texts.legend}</legend>
          {toggles.map((it) => {
            const id = it.id ?? it.label;
            return (
              <label key={id}>
                <input type="checkbox" checked={!hidden.has(id)} onChange={(e) => setVisible(id, e.target.checked)} data-layer={id} />
                <span className="map-legend-point" style={{ background: it.color }} aria-hidden="true" />
                {it.label}
              </label>
            );
          })}
        </fieldset>
      )}
      {/* vlastné miesta (T5-15) pod legendou – legenda patrí k mape, zoznam miest pribudne až po pridaní */}
      {status === 'ready' && texts.myPlaces && myPlaces !== 'off' && mapRef.current && boxRef.current && (
        <Suspense fallback={null}>
          <MyPlaces
            map={mapRef.current}
            box={boxRef.current}
            texts={texts.myPlaces}
            startAdding={!showPlaces}
            takePendingClick={takePendingClick}
            onReady={myPlacesReady}
          />
        </Suspense>
      )}
    </>
  );
}

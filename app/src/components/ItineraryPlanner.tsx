'use client';
// Plánovač itinerára (T4-18, UC-4). Logika je v lib/itinerary.ts; tu je len stav a ovládanie.
//   - itinerár sa číta z adresy (?i=slug,slug) po načítaní a každá zmena sa hneď zapíše späť
//     cez history.replaceState – adresa je vždy aktuálny itinerár, Zdieľať ju pošle celú (ShareButton bez `url`)
//   - stránka je statická (output: 'export'), adresu preto čítame až v prehliadači, nie pri builde
//   - prístupnosť: natívne tlačidlá a select, zmeny ohlasuje role="status", fokus sa po odobratí
//     či posune nestratí, tlačidlá na okraji zoznamu sú aria-disabled (ostanú fokusovateľné)
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import MapLoader from '@/components/MapLoader';
import ShareButton from '@/components/ShareButton';
import type { itineraryTexts, mapTexts as mapTextsOf, shareTexts } from '@/lib/i18n';
import {
  addStops, DEFAULT_PROFILE, insertStop, isPinToken, itinerarySearch, MAX_STOPS, moveStop, parseItinerary, parseProfile, pinFromToken, pinToken, PROFILES,
  removeStop, reverseStops, straightLineKm, type Profile,
} from '@/lib/itinerary';
import type { FeatureCollection, LineFeature, LngLat, MapAdapter, PointFeature } from '@/lib/map';
import { formatCoords, loadPlaces, type MyPlace } from '@/lib/myPlaces';
import { loadGraph, routeStops } from '@/lib/routing';
import { formatDuration } from '@/lib/trailProfile';
import { fill, plural } from '@/lib/plural';

export type ItineraryPlace = { slug: string; name: string; category: string; lat: number; lon: number; href: string };
export type ItineraryTrail = { slug: string; name: string; stops: string[] };

type Stop = { key: string; name: string; category: string; lat: number; lon: number; href?: string; coords?: string };

type Props = {
  locale: string;
  title: string;
  places: ItineraryPlace[];
  trails: ItineraryTrail[];
  texts: ReturnType<typeof itineraryTexts>;
  share: ReturnType<typeof shareTexts>;
  /** texty mapy (T5-23); bez nich sa mapa nezobrazí */
  mapTexts?: ReturnType<typeof mapTextsOf>;
};

/** Trasa po cestách (T5-22) pre aktuálne zastávky a profil. */
type RouteInfo = { state: 'idle' | 'loading' | 'ok' | 'error'; km?: number; minutes?: number; straight?: boolean };

const ROUTE_LAYER = 'itinerary-route';
const STOPS_LAYER = 'itinerary-stops';
const DRAFT_LAYER = 'itinerary-draft';
const ROUTE_COLOR = '#1f4d3a';
const SLOVAKIA: LngLat = [19.7, 48.7];

const lineOf = (coordinates: LngLat[]): FeatureCollection<LineFeature> => ({
  type: 'FeatureCollection',
  features: coordinates.length > 1 ? [{ type: 'Feature', properties: { id: 'route', name: '' }, geometry: { type: 'LineString', coordinates } }] : [],
});
const pointsOf = (points: { id: string; name: string; lon: number; lat: number; label?: string }[]): FeatureCollection<PointFeature> => ({
  type: 'FeatureCollection',
  features: points.map((p) => ({ type: 'Feature', properties: { id: p.id, name: p.name, label: p.label }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })),
});

export default function ItineraryPlanner({ locale, title, places, trails, texts, share, mapTexts }: Props) {
  const bySlug = useMemo(() => new Map(places.map((p) => [p.slug, p])), [places]);
  const options = useMemo(() => [...places].sort((a, b) => a.name.localeCompare(b.name, locale)), [places, locale]);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [place, setPlace] = useState('');
  const [trail, setTrail] = useState('');
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [myPlaces, setMyPlaces] = useState<MyPlace[]>([]);
  const [myPlace, setMyPlace] = useState('');
  const [status, setStatus] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  const frame = useRef<number | undefined>(undefined);
  // T5-23: mapa – klik pridá pin, ktorý sa zaradí za zvolenú zastávku; trasa sa prepočíta po cestách
  const mapRef = useRef<MapAdapter | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [draft, setDraft] = useState<{ lat: number; lon: number } | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftAt, setDraftAt] = useState('0');
  const [route, setRoute] = useState<RouteInfo>({ state: 'idle' });
  const slugsRef = useRef(slugs);
  slugsRef.current = slugs;
  const routeRun = useRef(0);

  const count = (n: number) => plural(locale, n, texts.places);
  const stopOf = (key: string): Stop | null => {
    if (isPinToken(key)) {
      const pin = pinFromToken(key);
      if (!pin) return null;
      const coords = formatCoords(pin);
      return { key, name: pin.name || coords, category: texts.pin, lat: pin.lat, lon: pin.lon, coords: pin.name ? coords : undefined };
    }
    const p = bySlug.get(key);
    return p ? { key, name: p.name, category: p.category, lat: p.lat, lon: p.lon, href: p.href } : null;
  };
  const nameOf = (key: string) => stopOf(key)?.name ?? key;

  /** Ohlásenie čítačke; rovnaký text dvakrát po sebe sa ohlási tiež (najprv sa región vyprázdni). */
  function announce(text: string) {
    setStatus('');
    window.cancelAnimationFrame(frame.current ?? 0);
    frame.current = window.requestAnimationFrame(() => setStatus(text));
  }

  // 1) po načítaní: itinerár z adresy
  useEffect(() => {
    const parsed = parseItinerary(window.location.search, new Set(bySlug.keys()));
    setSlugs(parsed.slugs);
    setProfile(parseProfile(window.location.search));
    setMyPlaces(loadPlaces(texts.pinDefault));
    if (parsed.dropped > 0) announce(fill(texts.dropped, { dropped: parsed.dropped }));
    setReady(true);
    return () => window.cancelAnimationFrame(frame.current ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- len raz po načítaní stránky
  }, []);

  // 2) každá zmena -> adresa (bez nového záznamu v histórii, tlačidlo Späť vedie preč zo stránky)
  useEffect(() => {
    if (!ready) return;
    const search = itinerarySearch(slugs, window.location.search, profile);
    if (search !== window.location.search) {
      window.history.replaceState(window.history.state, '', window.location.pathname + search + window.location.hash);
    }
    // fokus po odobratí / posune / vymazaní (prvok, na ktorom bol, mohol zmiznúť)
    if (focusNext.current) {
      root.current?.querySelector<HTMLElement>(`[data-focus="${focusNext.current}"]`)?.focus();
      focusNext.current = null;
    }
  }, [slugs, profile, ready]);

  function add(list: string[], one: boolean, focusIfEmpty: string) {
    if (list.length === 0) {
      root.current?.querySelector<HTMLElement>(`[data-focus="${focusIfEmpty}"]`)?.focus();
      return;
    }
    const r = addStops(slugs, list);
    if (r.added.length === 0) {
      announce(slugs.length >= MAX_STOPS ? fill(texts.full, { max: MAX_STOPS }) : fill(texts.already, { name: nameOf(list[0]) }));
      return;
    }
    setSlugs(r.slugs);
    announce(
      one
        ? fill(texts.added, { name: nameOf(r.added[0]), count: count(r.slugs.length) })
        : fill(texts.addedMany, { added: r.added.length, count: count(r.slugs.length) }) +
            (r.slugs.length >= MAX_STOPS && r.added.length < list.length ? ' ' + fill(texts.full, { max: MAX_STOPS }) : ''),
    );
  }

  function remove(slug: string) {
    const i = slugs.indexOf(slug);
    const next = removeStop(slugs, slug);
    const neighbour = next[i] ?? next[i - 1];
    focusNext.current = neighbour ? `${neighbour}:remove` : 'heading';
    setSlugs(next);
    announce(fill(texts.removed, { name: nameOf(slug), count: count(next.length) }));
  }

  function move(slug: string, by: -1 | 1) {
    const next = moveStop(slugs, slug, by);
    if (next.indexOf(slug) === slugs.indexOf(slug)) return; // na okraji (aria-disabled)
    focusNext.current = `${slug}:${by < 0 ? 'up' : 'down'}`;
    setSlugs(next);
    announce(fill(texts.moved, { name: nameOf(slug), pos: next.indexOf(slug) + 1, total: next.length }));
  }

  function reverse() {
    if (slugs.length < 2) return;
    const next = reverseStops(slugs);
    focusNext.current = 'reverse';
    setSlugs(next);
    announce(fill(texts.reversed, { first: nameOf(next[0]), last: nameOf(next[next.length - 1]) }));
  }

  function changeProfile(next: Profile) {
    setProfile(next);
    announce(fill(texts.profileChanged, { profile: texts.profiles[next] }));
  }

  function onMapReady(map: MapAdapter) {
    mapRef.current = map;
    map.onMapClick(([lon, lat]) => {
      setDraft({ lat, lon });
      setDraftAt(String(slugsRef.current.length)); // predvolene na koniec
    });
    setMapReady(true);
  }

  function addPin() {
    if (!draft) return;
    const token = pinToken({ lat: draft.lat, lon: draft.lon, name: draftName.trim() });
    const r = insertStop(slugs, token, Number(draftAt));
    if (!r.added) {
      announce(slugs.length >= MAX_STOPS ? fill(texts.full, { max: MAX_STOPS }) : fill(texts.already, { name: nameOf(token) }));
      return;
    }
    setSlugs(r.slugs);
    setDraft(null);
    setDraftName('');
    focusNext.current = `${token}:remove`;
    announce(fill(texts.pinAdded, { name: nameOf(token), pos: r.slugs.indexOf(token) + 1, total: r.slugs.length }));
  }

  function clear() {
    focusNext.current = 'heading';
    setSlugs([]);
    announce(texts.cleared);
  }

  const stops = slugs.flatMap((s) => stopOf(s) ?? []);
  const chosenPlace = myPlaces.find((p) => p.id === myPlace);
  const km = straightLineKm(stops);
  const stopsKey = stops.map((p) => `${p.lon},${p.lat}`).join(';');

  // T5-23: zastávky a rozpracovaný pin na mape
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    map.setLayerData(STOPS_LAYER, pointsOf(stops.map((p, i) => ({ id: p.key, name: p.name, label: `${i + 1}. ${p.name}`, lon: p.lon, lat: p.lat }))));
    map.setLayerData(DRAFT_LAYER, pointsOf(draft ? [{ id: 'draft', name: texts.pinDraft, lon: draft.lon, lat: draft.lat }] : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stopsKey zastupuje stops
  }, [mapReady, stopsKey, draft, slugs]);

  // T5-23: trasa po cestách cez graf zvoleného profilu (T5-21, T5-22) – po každej zmene zastávok či profilu
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    const coords: LngLat[] = stops.map((p) => [p.lon, p.lat]);
    const run = ++routeRun.current;
    if (coords.length < 2) {
      map.setLayerData(ROUTE_LAYER, lineOf([]));
      setRoute({ state: 'idle' });
      return;
    }
    setRoute({ state: 'loading' });
    loadGraph(profile)
      .then((graph) => {
        if (run !== routeRun.current) return; // medzitým prišla novšia zmena
        const r = routeStops(graph, coords);
        map.setLayerData(ROUTE_LAYER, lineOf(r.line));
        setRoute({ state: 'ok', km: Math.round(r.lengthM / 100) / 10, minutes: r.durationS / 60, straight: r.legs.some((l) => !l.onNetwork) });
      })
      .catch(() => {
        if (run !== routeRun.current) return;
        map.setLayerData(ROUTE_LAYER, lineOf(coords));
        setRoute({ state: 'error' });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stopsKey zastupuje stops
  }, [mapReady, stopsKey, profile]);

  const insertOptions = [
    { value: '0', label: texts.atStart },
    ...stops.slice(0, -1).map((p, i) => ({ value: String(i + 1), label: fill(texts.after, { pos: i + 1, name: p.name }) })),
    ...(stops.length ? [{ value: String(stops.length), label: texts.atEnd }] : []),
  ];

  return (
    <div className="itinerary" ref={root}>
      <section className="itinerary-add filters" aria-labelledby="itinerary-add-heading">
        <h2 id="itinerary-add-heading">{texts.add}</h2>
        <div className="filters-row">
          <label>
            {texts.place}
            <select value={place} onChange={(e) => setPlace(e.target.value)} data-focus="place-select">
              <option value="">{texts.choose}</option>
              {options.map((p) => <option key={p.slug} value={p.slug}>{p.name} ({p.category})</option>)}
            </select>
          </label>
          <button type="button" className="itinerary-btn" disabled={!ready} onClick={() => add(place ? [place] : [], true, 'place-select')}>
            {texts.placeButton}
          </button>
        </div>
        <div className="filters-row">
          <label>
            {texts.trail}
            <select value={trail} onChange={(e) => setTrail(e.target.value)} data-focus="trail-select">
              <option value="">{texts.choose}</option>
              {trails.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}
            </select>
          </label>
          <button
            type="button"
            className="itinerary-btn"
            disabled={!ready}
            onClick={() => add(trails.find((t) => t.slug === trail)?.stops ?? [], false, 'trail-select')}
          >
            {texts.trailButton}
          </button>
        </div>
        {myPlaces.length > 0 && (
          <div className="filters-row">
            <label>
              {texts.myPlace}
              <select value={myPlace} onChange={(e) => setMyPlace(e.target.value)} data-focus="my-place-select">
                <option value="">{texts.choose}</option>
                {myPlaces.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatCoords(p)})</option>)}
              </select>
            </label>
            <button
              type="button"
              className="itinerary-btn"
              disabled={!ready}
              onClick={() => add(chosenPlace ? [pinToken(chosenPlace)] : [], true, 'my-place-select')}
            >
              {texts.myPlaceButton}
            </button>
          </div>
        )}
      </section>

      {mapTexts && (
        <section className="itinerary-map" aria-label={texts.map}>
          <MapLoader
            label={texts.map}
            center={SLOVAKIA}
            zoom={6.5}
            texts={{ ...mapTexts, myPlaces: undefined }}
            layers={[
              { id: ROUTE_LAYER, kind: 'line', color: ROUTE_COLOR, data: lineOf([]) },
              { id: STOPS_LAYER, kind: 'points', color: ROUTE_COLOR, data: pointsOf([]) },
              { id: DRAFT_LAYER, kind: 'points', color: '#ad1457', data: pointsOf([]) },
            ]}
            onReady={onMapReady}
          />
          <p className="note">{texts.mapHint}</p>
          {draft && (
            <div className="filters-row itinerary-pin" id="itinerary-pin">
              <p className="itinerary-pin-title">{texts.pinDraft}: {formatCoords(draft)}</p>
              <label>
                {texts.pinName}
                <input type="text" value={draftName} maxLength={60} onChange={(e) => setDraftName(e.target.value)} data-focus="pin-name" />
              </label>
              <label>
                {texts.insertAt}
                <select value={draftAt} onChange={(e) => setDraftAt(e.target.value)} data-focus="pin-at">
                  {insertOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <button type="button" className="itinerary-btn" onClick={addPin}>{texts.addPin}</button>
              <button type="button" className="itinerary-btn" onClick={() => setDraft(null)}>{texts.cancel}</button>
            </div>
          )}
        </section>
      )}

      <section className="itinerary-list" aria-labelledby="itinerary-heading">
        <h2 id="itinerary-heading" tabIndex={-1} data-focus="heading">{texts.heading}</h2>
        {/* role="status" musí byť v DOM od začiatku, inak čítačka obrazovky zmenu neohlási */}
        <p className="itinerary-status" role="status">{status}</p>
        {stops.length === 0 ? (
          <p className="muted">{texts.empty}</p>
        ) : (
          <>
            <div className="itinerary-tools">
              <p className="itinerary-summary">
                {stops.length < 2 ? count(stops.length) : fill(texts.summaryKm, { count: count(stops.length), km })}
              </p>
              {route.state !== 'idle' && (
                <p className="itinerary-route" id="itinerary-route">
                  {route.state === 'loading' && texts.routeLoading}
                  {route.state === 'ok' && fill(texts.route, { km: (route.km ?? 0).toLocaleString(locale === 'en' ? 'en-GB' : 'sk-SK'), time: formatDuration(route.minutes ?? 0, locale === 'en' ? 'en' : 'sk') })}
                  {route.state === 'ok' && route.straight && ` ${texts.routeStraight}`}
                  {route.state === 'error' && texts.routeOffline}
                </p>
              )}
              {stops.length > 1 && (
                <button type="button" className="itinerary-btn small" data-focus="reverse" aria-controls="itinerary-stops" onClick={reverse}>
                  <span aria-hidden="true">⇅ </span>{texts.reverse}
                </button>
              )}
            </div>
            <fieldset className="itinerary-profile">
              <legend>{texts.profile}</legend>
              {PROFILES.map((p) => (
                <label key={p}>
                  <input type="radio" name="itinerary-profile" value={p} checked={profile === p} onChange={() => changeProfile(p)} />
                  {texts.profiles[p]}
                </label>
              ))}
            </fieldset>
            <ol className="itinerary-stops" id="itinerary-stops">
              {stops.map((p, i) => (
                <li key={p.key}>
                  <div className="itinerary-row">
                  <span className="itinerary-stop">
                    {p.href ? <Link prefetch={false} href={p.href}>{p.name}</Link> : p.name}
                    <span className="muted"> · {p.category}{p.coords ? ` · ${p.coords}` : ''}</span>
                  </span>
                  <span className="itinerary-actions">
                    <StopButton focus={`${p.key}:up`} edge={i === 0} onClick={() => move(p.key, -1)} label={texts.up} name={p.name} />
                    <StopButton focus={`${p.key}:down`} edge={i === stops.length - 1} onClick={() => move(p.key, 1)} label={texts.down} name={p.name} />
                    <StopButton focus={`${p.key}:remove`} onClick={() => remove(p.key)} label={texts.remove} name={p.name} />
                  </span>
                  </div>
                </li>
              ))}
            </ol>
            <div className="itinerary-share">
              <ShareButton title={title} texts={{ ...share, urlLabel: texts.shareLabel }} />
              <button type="button" className="itinerary-btn" onClick={clear}>{texts.clear}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

/** Tlačidlo pri zastávke: viditeľne „Vyššie“, čítačka počuje „Vyššie: Devín“ (WCAG 2.5.3 – názov začína viditeľným textom). */
function StopButton({ focus, edge = false, onClick, label, name }: {
  focus: string; edge?: boolean; onClick: () => void; label: string; name: string;
}) {
  return (
    <button type="button" className="itinerary-btn small" data-focus={focus} aria-label={`${label}: ${name}`} aria-disabled={edge || undefined} onClick={onClick}>
      {label}
    </button>
  );
}

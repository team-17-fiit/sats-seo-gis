'use client';
// Moje miesta na mape (T5-15, S5-6): návštevník si pridá vlastný bod, premenuje ho a zmaže.
// Logika je v lib/myPlaces.ts; tu je stav, ovládanie a napojenie na MapAdapter (komponent nevie, či je pod
// ním MapLibre alebo statický náhľad). MapLoader ho načíta až po načítaní mapy (React.lazy).
//   - pridávanie zapína tlačidlo „Pridať miesto“ v rohu mapy; až potom klik do mapy pridá bod – pri posúvaní mapy
//     tak nevznikajú body omylom a klik do mapy ostane voľný pre iné funkcie (napr. zastávky trasy, T5-23)
//   - klávesnica: canvas mapy sa „kliknúť“ nedá, preto je v režime pridávania zameriavač v strede mapy
//     a tlačidlo „Pridať sem“ – mapu posunieš šípkami a potvrdíš
//   - formulár na názov: na širokej obrazovke bublina pri bode na mape, na úzkej (mobil) a v statickom
//     náhľade panel pod mapou; zoznam miest s Premenovať a Zmazať je vždy pod mapou (body na canvase
//     nie sú fokusovateľné, zoznam je cesta k nim pre klávesnicu a čítačku)
//   - zmeny ohlasuje aria-live, fokus sa po uložení, zrušení či zmazaní vráti na rozumné miesto, Escape zruší
// Uloženie v prehliadači a zdieľanie odkazom (T5-16): lib/myPlaces.ts (loadPlaces, savePlaces, placesShareUrl).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ShareButton from '@/components/ShareButton';
import type { myPlacesTexts } from '@/lib/i18n';
import type { LngLat, MapAdapter } from '@/lib/map';
import {
  addPlace, defaultName, formatCoords, isMyPlaceId, loadPlaces, MAX_PLACES, mergePlaces, MY_PLACES_LAYER, NAME_MAX, parseSharedPlaces,
  parseStoredPlaces, placesSearch, placesShareUrl, placesToGeoJSON, removePlace, renamePlace, roundCoord, savePlaces, STORAGE_KEY,
  viewForPlaces, type MergeResult, type MyPlace, type SharedPlaces,
} from '@/lib/myPlaces';
import { fill } from '@/lib/plural';

export type MyPlacesTexts = ReturnType<typeof myPlacesTexts>;

/** Okraj bodu vlastného miesta (= --color-ink); výplň je biela – nepletie sa s farbami skupín miest ani trás. */
export const MY_PLACE_STROKE = '#14221b';
/** Od tejto šírky okna je formulár bublina na mape, pod ňou panel pod mapou. */
const WIDE = '(min-width: 64rem)';

/** mapy, ktoré už vrstvu vlastných miest majú (React v dev režime spúšťa efekt dvakrát, MapLibre by druhú vrstvu s rovnakým id odmietol) */
const withLayer = new WeakSet<MapAdapter>();

type Editing = { kind: 'new'; lngLat: LngLat } | { kind: 'edit'; id: string } | null;

type Props = {
  map: MapAdapter;
  box: HTMLElement;
  texts: MyPlacesTexts;
  /** komponent sa stiahol po kliknutí na „Pridať miesto“ v MapLoader – začne rovno v režime pridávania */
  startAdding?: boolean;
  /** klik do mapy, ktorý prišiel, kým sa komponent sťahoval (MapLoader ho podrží) */
  takePendingClick?: () => LngLat | null;
  /** komponent je pripojený a jeho tlačidlá sú v DOM (MapLoader skryje svoje dočasné tlačidlo) */
  onReady?: () => void;
};

export default function MyPlaces({ map, box, texts, startAdding = false, takePendingClick, onReady }: Props) {
  const [start] = useState(() => {
    const shared = parseSharedPlaces(window.location.search);
    return { shared, merged: mergePlaces(loadPlaces(texts.defaultName), shared.places, texts.defaultName) };
  });
  const [places, setPlaces] = useState<MyPlace[]>(start.merged.places);
  const [persisted, setPersisted] = useState(true);
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(startAdding);
  const [editing, setEditing] = useState<Editing>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [wide, setWide] = useState(false);
  const [popupHost, setPopupHost] = useState<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  const frame = useRef<number | undefined>(undefined);
  // aktuálny stav pre callbacky mapy (zaregistrované raz)
  const state = useRef({ adding, editing, places });
  state.current = { adding, editing, places };

  const placeOf = (id: string) => places.find((p) => p.id === id);

  /** Ohlásenie čítačke; rovnaký text dvakrát po sebe sa ohlási tiež (najprv sa región vyprázdni). */
  function announce(text: string) {
    setStatus('');
    window.cancelAnimationFrame(frame.current ?? 0);
    frame.current = window.requestAnimationFrame(() => setStatus(text));
  }

  function focus(key: string) {
    focusNext.current = key;
  }

  function startNew(lngLat: LngLat) {
    setEditing({ kind: 'new', lngLat: [roundCoord(lngLat[0]), roundCoord(lngLat[1])] });
    setAdding(false);
  }

  function startEdit(id: string, moveMap: boolean) {
    const p = state.current.places.find((x) => x.id === id);
    if (!p) return;
    if (moveMap) map.setView([p.lon, p.lat], map.getView().zoom); // bublina musí byť vo výreze mapy
    setAdding(false);
    setName(p.name);
    setEditing({ kind: 'edit', id });
  }

  // 1) vrstva bodov a kliky z mapy – raz po pripojení
  useEffect(() => {
    if (!withLayer.has(map)) {
      map.addLayer({ id: MY_PLACES_LAYER, kind: 'points', color: '#fff', stroke: MY_PLACE_STROKE, popup: false, data: placesToGeoJSON([]) });
      withLayer.add(map);
    }
    const offMap = map.onMapClick((lngLat) => {
      const { adding: on, editing: ed } = state.current;
      // klik počas pridávania pridá bod; klik pri rozpracovanom novom mieste ho presunie
      if (on || ed?.kind === 'new') startNew(lngLat);
    });
    const offPoi = map.onPoiClick((id) => {
      if (isMyPlaceId(id)) startEdit(id, false);
    });
    const early = startAdding ? takePendingClick?.() : null;
    if (early) startNew(early); // používateľ klikol do mapy skôr, než sa komponent stiahol
    else if (startAdding) {
      focus('add'); // fokus bol na dočasnom tlačidle v MapLoader, ktoré teraz zmizne
      announce(texts.hint);
    }
    const { shared, merged } = start;
    if (shared.places.length + shared.dropped > 0) {
      const url = new URL(window.location.href);
      window.history.replaceState(window.history.state, '', url.pathname + placesSearch([], url.search) + url.hash);
      const view = viewForPlaces(shared.places, box.clientWidth, box.clientHeight);
      if (view) map.setView(view.center, view.zoom);
      const message = linkMessage(merged, shared, texts);
      setNotice(message);
      if (!startAdding) announce(message);
    }
    onReady?.();
    return () => {
      offMap();
      offPoi();
      window.cancelAnimationFrame(frame.current ?? 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mapa je počas života komponentu tá istá
  }, [map]);

  // 2) body na mape: uložené miesta + rozpracované nové miesto
  useEffect(() => {
    const draft: MyPlace[] = editing?.kind === 'new'
      ? [{ id: 'miesto-nove', name: name || texts.newPlace, lon: editing.lngLat[0], lat: editing.lngLat[1] }]
      : [];
    map.setLayerData(MY_PLACES_LAYER, placesToGeoJSON([...places, ...draft]));
    // názov rozpracovaného miesta sa do mapy nepíše pri každom písmene – stačí poloha
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, places, editing]);

  useEffect(() => {
    setPersisted(savePlaces(places));
  }, [places]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setPlaces(parseStoredPlaces(e.newValue, texts.defaultName));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [texts.defaultName]);

  // 3) šírka okna – bublina alebo panel
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // 4) bublina na mape pre formulár (len široká obrazovka a adaptér, ktorý bublinu vie)
  const editedPlace = editing?.kind === 'edit' ? placeOf(editing.id) : undefined;
  const formAt: LngLat | null = editing?.kind === 'new' ? editing.lngLat : editedPlace ? [editedPlace.lon, editedPlace.lat] : null;
  const formKey = editing ? `${editing.kind}:${formAt?.join(',')}` : '';
  useEffect(() => {
    if (!formAt || !wide || map.kind !== 'maplibre') return;
    const host = document.createElement('div');
    const close = map.openPopup(formAt, host, () => cancel());
    if (!close) return;
    setPopupHost(host);
    return () => {
      close();
      setPopupHost(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- formKey zahŕňa polohu aj druh formulára
  }, [formKey, wide, map]);

  // 5) Escape zruší pridávanie aj rozpracovaný formulár
  useEffect(() => {
    if (!adding && !editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // 6) kurzor zameriavača nad mapou počas pridávania
  useEffect(() => {
    box.classList.toggle('is-adding', adding);
    return () => box.classList.remove('is-adding');
  }, [box, adding]);

  // 7) fokus po zmene (prvok, na ktorom bol, mohol zmiznúť)
  useEffect(() => {
    if (!focusNext.current) return;
    const key = focusNext.current;
    focusNext.current = null;
    const scope = [root.current, tools.current, popupHost];
    for (const el of scope) {
      const target = el?.querySelector<HTMLElement>(`[data-focus="${key}"]`);
      if (target) {
        target.focus();
        return;
      }
    }
  });

  function toggleAdding() {
    setNotice('');
    if (adding || editing?.kind === 'new') {
      cancel();
      return;
    }
    if (places.length >= MAX_PLACES) {
      announce(fill(texts.full, { max: MAX_PLACES }));
      return;
    }
    setEditing(null);
    setName(''); // po zrušenom premenovaní nesmie ostať v poli starý názov
    setAdding(true);
    announce(texts.hint);
  }

  function addHere() {
    startNew(map.getView().center);
  }

  function cancel() {
    const { adding: on, editing: ed } = state.current;
    if (!on && !ed) return;
    setAdding(false);
    setEditing(null);
    setName('');
    if (ed?.kind === 'edit') focus(`${ed.id}:rename`);
    else {
      focus('add');
      announce(texts.cancelled);
    }
  }

  function save() {
    if (editing?.kind === 'new') {
      const r = addPlace(places, editing.lngLat, name, texts.defaultName);
      if (!r.ok) {
        announce(r.reason === 'full' ? fill(texts.full, { max: MAX_PLACES }) : texts.cancelled);
        cancel();
        return;
      }
      setPlaces(r.places);
      setEditing(null);
      setName('');
      focus('add');
      announce(fill(texts.added, { name: r.place.name, count: r.places.length }));
    } else if (editing?.kind === 'edit') {
      const next = renamePlace(places, editing.id, name);
      setPlaces(next);
      setEditing(null);
      setName('');
      focus(`${editing.id}:rename`);
      const p = next.find((x) => x.id === editing.id);
      if (p) announce(fill(texts.renamed, { name: p.name }));
    }
  }

  function remove(id: string) {
    const p = placeOf(id);
    if (!p) return;
    const i = places.indexOf(p);
    const next = removePlace(places, id);
    const neighbour = next[i] ?? next[i - 1];
    setNotice('');
    focus(neighbour ? `${neighbour.id}:remove` : 'add');
    if (editing) setEditing(null);
    setName('');
    setPlaces(next);
    announce(fill(texts.removed, { name: p.name, count: next.length }));
  }

  // o umiestnení formulára sa rozhodne hneď, nie až keď vznikne bublina – inak by panel pod mapou na okamih bliknul
  const inPopup = wide && map.kind === 'maplibre';
  const form = editing && formAt && (
    <PlaceForm
      key={formKey}
      title={editing.kind === 'new' ? texts.newPlace : texts.edit}
      coords={formatCoords({ lon: formAt[0], lat: formAt[1] })}
      name={name}
      placeholder={editing.kind === 'new' ? defaultName(places, texts.defaultName) : editedPlace?.name ?? ''}
      onName={setName}
      onSave={save}
      onCancel={cancel}
      onRemove={editing.kind === 'edit' ? () => remove(editing.id) : undefined}
      inPopup={inPopup}
      texts={texts}
    />
  );
  const full = places.length >= MAX_PLACES;

  return (
    <>
      {/* ovládanie v rohu mapy: v DOM je až po načítaní mapy a nič neposúva (CLS) */}
      {createPortal(
        <>
          <div className="my-places-tools" ref={tools}>
            <button
              type="button"
              className="map-tool-btn"
              data-focus="add"
              aria-pressed={adding}
              aria-disabled={(full && !adding) || undefined}
              onClick={toggleAdding}
            >
              <span aria-hidden="true">+ </span>{texts.add}
            </button>
            {adding && (
              <div className="my-places-adding">
                <p className="my-places-hint">{texts.hint}</p>
                <button type="button" className="map-tool-btn" data-focus="add-here" onClick={addHere}>{texts.addHere}</button>
                <button type="button" className="map-tool-btn" onClick={cancel}>{texts.cancel}</button>
              </div>
            )}
          </div>
          {adding && <div className="my-places-crosshair" aria-hidden="true" />}
        </>,
        box,
      )}
      {popupHost && form && createPortal(form, popupHost)}

      <div className="my-places" ref={root}>
        {/* aria-live musí byť v DOM od začiatku, inak čítačka prvú zmenu neohlási */}
        <p className="visually-hidden" aria-live="polite" id="my-places-status">{status}</p>
        {(places.length > 0 || (form && !inPopup) || notice) && (
          <section aria-labelledby="my-places-heading" id="my-places">
            <h2 id="my-places-heading">
              <span className="my-places-swatch" aria-hidden="true" />
              {texts.heading} ({places.length})
            </h2>
            {notice && <p className="my-places-notice">{notice}</p>}
            {!inPopup && form}
            {places.length > 0 && (
              <>
                <ul className="my-places-list" id="my-places-list">
                  {places.map((p) => (
                    <li key={p.id}>
                      <span className="my-places-name">
                        {p.name}
                        <span className="muted"> · {formatCoords(p)}</span>
                      </span>
                      <span className="my-places-actions">
                        <button type="button" className="itinerary-btn small" data-focus={`${p.id}:rename`} aria-label={`${texts.rename}: ${p.name}`} onClick={() => startEdit(p.id, true)}>
                          {texts.rename}
                        </button>
                        <button type="button" className="itinerary-btn small" data-focus={`${p.id}:remove`} aria-label={`${texts.remove}: ${p.name}`} onClick={() => remove(p.id)}>
                          {texts.remove}
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="my-places-share">
                  <ShareButton url={placesShareUrl(window.location.href, places)} title={texts.shareTitle} texts={texts.share} />
                </div>
                <p className="note">{persisted ? texts.note : texts.notSaved}</p>
              </>
            )}
          </section>
        )}
      </div>
    </>
  );
}

function linkMessage(merged: MergeResult, shared: SharedPlaces, texts: MyPlacesTexts): string {
  if (!shared.places.length) return texts.fromLinkInvalid;
  const parts = [merged.added ? fill(texts.fromLink, { count: merged.added, total: merged.places.length }) : merged.overLimit ? '' : texts.fromLinkKnown];
  if (merged.overLimit) parts.push(fill(texts.fromLinkFull, { count: merged.overLimit, max: MAX_PLACES }));
  return parts.filter(Boolean).join(' ');
}

function PlaceForm({ title, coords, name, placeholder, onName, onSave, onCancel, onRemove, inPopup, texts }: {
  title: string;
  coords: string;
  name: string;
  placeholder: string;
  onName: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onRemove?: () => void;
  inPopup: boolean;
  texts: MyPlacesTexts;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    // v bubline bez posunu (prehliadač by inak posunul obsah mapy); pod mapou formulár ukážeme – na mobile
    // je po ťuknutí do mapy mimo obrazovky
    el.focus({ preventScroll: true });
    if (!inPopup) el.closest('form')?.scrollIntoView({ block: 'nearest' });
    el.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- len pri otvorení formulára
  }, []);
  return (
    <form
      className="place-form"
      id="my-place-form"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <p className="place-form-title">{title}</p>
      <label>
        {texts.name}
        <input
          ref={input}
          type="text"
          value={name}
          maxLength={NAME_MAX}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => onName(e.target.value)}
        />
      </label>
      <p className="place-form-coords muted">{coords}</p>
      <div className="place-form-actions">
        <button type="submit" className="itinerary-btn small">{texts.save}</button>
        {onRemove && <button type="button" className="itinerary-btn small" onClick={onRemove}>{texts.remove}</button>}
        <button type="button" className="itinerary-btn small" onClick={onCancel}>{texts.cancel}</button>
      </div>
    </form>
  );
}

'use client';
// Plánovač itinerára (T4-18, UC-4). Logika je v lib/itinerary.ts; tu je len stav a ovládanie.
//   - itinerár sa číta z adresy (?i=slug,slug) po načítaní a každá zmena sa hneď zapíše späť
//     cez history.replaceState – adresa je vždy aktuálny itinerár, Zdieľať ju pošle celú (ShareButton bez `url`)
//   - stránka je statická (output: 'export'), adresu preto čítame až v prehliadači, nie pri builde
//   - prístupnosť: natívne tlačidlá a select, zmeny ohlasuje role="status", fokus sa po odobratí
//     či posune nestratí, tlačidlá na okraji zoznamu sú aria-disabled (ostanú fokusovateľné)
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import ShareButton from '@/components/ShareButton';
import type { itineraryTexts, shareTexts } from '@/lib/i18n';
import { addStops, itinerarySearch, MAX_STOPS, moveStop, parseItinerary, removeStop, reverseStops, straightLineKm } from '@/lib/itinerary';
import { fill, plural } from '@/lib/plural';

export type ItineraryPlace = { slug: string; name: string; category: string; lat: number; lon: number; href: string };
export type ItineraryTrail = { slug: string; name: string; stops: string[] };

type Props = {
  locale: string;
  title: string;
  places: ItineraryPlace[];
  trails: ItineraryTrail[];
  texts: ReturnType<typeof itineraryTexts>;
  share: ReturnType<typeof shareTexts>;
};

export default function ItineraryPlanner({ locale, title, places, trails, texts, share }: Props) {
  const bySlug = useMemo(() => new Map(places.map((p) => [p.slug, p])), [places]);
  const options = useMemo(() => [...places].sort((a, b) => a.name.localeCompare(b.name, locale)), [places, locale]);
  const [slugs, setSlugs] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [place, setPlace] = useState('');
  const [trail, setTrail] = useState('');
  const [status, setStatus] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  const frame = useRef<number | undefined>(undefined);

  const count = (n: number) => plural(locale, n, texts.places);
  const nameOf = (slug: string) => bySlug.get(slug)?.name ?? slug;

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
    if (parsed.dropped > 0) announce(fill(texts.dropped, { dropped: parsed.dropped }));
    setReady(true);
    return () => window.cancelAnimationFrame(frame.current ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- len raz po načítaní stránky
  }, []);

  // 2) každá zmena -> adresa (bez nového záznamu v histórii, tlačidlo Späť vedie preč zo stránky)
  useEffect(() => {
    if (!ready) return;
    const search = itinerarySearch(slugs, window.location.search);
    if (search !== window.location.search) {
      window.history.replaceState(window.history.state, '', window.location.pathname + search + window.location.hash);
    }
    // fokus po odobratí / posune / vymazaní (prvok, na ktorom bol, mohol zmiznúť)
    if (focusNext.current) {
      root.current?.querySelector<HTMLElement>(`[data-focus="${focusNext.current}"]`)?.focus();
      focusNext.current = null;
    }
  }, [slugs, ready]);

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

  function clear() {
    focusNext.current = 'heading';
    setSlugs([]);
    announce(texts.cleared);
  }

  const stops = slugs.flatMap((s) => bySlug.get(s) ?? []);
  const km = straightLineKm(stops);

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
      </section>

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
              {stops.length > 1 && (
                <button type="button" className="itinerary-btn small" data-focus="reverse" aria-controls="itinerary-stops" onClick={reverse}>
                  <span aria-hidden="true">⇅ </span>{texts.reverse}
                </button>
              )}
            </div>
            <ol className="itinerary-stops" id="itinerary-stops">
              {stops.map((p, i) => (
                <li key={p.slug}>
                  <div className="itinerary-row">
                  <span className="itinerary-stop">
                    <Link prefetch={false} href={p.href}>{p.name}</Link>
                    <span className="muted"> · {p.category}</span>
                  </span>
                  <span className="itinerary-actions">
                    <StopButton focus={`${p.slug}:up`} edge={i === 0} onClick={() => move(p.slug, -1)} label={texts.up} name={p.name} />
                    <StopButton focus={`${p.slug}:down`} edge={i === stops.length - 1} onClick={() => move(p.slug, 1)} label={texts.down} name={p.name} />
                    <StopButton focus={`${p.slug}:remove`} onClick={() => remove(p.slug)} label={texts.remove} name={p.name} />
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

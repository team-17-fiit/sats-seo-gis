// Detail trasy (SSG): opis, zoradené zastávky, mapa cez MapAdapter, JSON-LD TouristTrip.
import type { Metadata } from 'next';
import Link from 'next/link';
import JsonLd from '@/components/JsonLd';
import LangSwitch from '@/components/LangSwitch';
import { LEGEND_GROUPS, poiGroupOf } from '@/lib/map/style';
import MapLoader from '@/components/MapLoader';
import NearbyPois from '@/components/NearbyPois';
import ShareButton from '@/components/ShareButton';
import Stripes from '@/components/Stripes';
import { alternatesFor, mapTexts, pagePath, pick, shareTexts, T, type Locale } from '@/lib/i18n';
import { socialMetadata } from '@/lib/og';
import { breadcrumbJsonLd, trailCrumbs } from '@/lib/breadcrumbs';
import { itineraryHref } from '@/lib/itinerary';
import {
  difficultyLabel, getPath, localizeStops, pathLineFile, stopsToGeoJSON, trailName, trailProfiles, trailSummary, viewFor,
  type TrailPath,
} from '@/lib/paths';
import { formatDuration, formatLength } from '@/lib/trailProfile';
import { nearbyTexts } from '@/lib/pois';
import { SITE_URL, TILES_URL, withBasePath } from '@/lib/site';
import { poiGroupLayerId, SURROUNDINGS_MIN_ZOOM, surroundingsLayers } from '@/lib/map/surroundings';

function description(p: TrailPath, locale: Locale): string {
  const name = trailName(p, locale);
  return T[locale].trailDescription(trailSummary(p, locale) ?? name, p.stops.length, difficultyLabel(p.difficulty, locale));
}

export function trailMetadata(locale: Locale, slug: string): Metadata {
  const p = getPath(slug);
  if (!p) return {};
  const title = trailName(p, locale);
  const desc = description(p, locale);
  return {
    title,
    description: desc,
    alternates: alternatesFor(locale, 'trail', p.slug),
    ...socialMetadata(locale, 'trail', p.slug, title, desc, 'article'),
  };
}

export default function TrailView({ locale, path }: { locale: Locale; path: TrailPath }) {
  const t = T[locale];
  const p = path;
  const view = viewFor(p);
  const name = trailName(p, locale);
  const summary = trailSummary(p, locale);
  const first = p.stops[0];

  return (
    <>
      <JsonLd data={breadcrumbJsonLd(trailCrumbs(locale, { slug: p.slug, name }), SITE_URL)} />
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'TouristTrip',
          name,
          // null by bol neplatný JSON-LD: bez kurátorského zhrnutia použijeme meta description
          description: summary ?? description(p, locale),
          url: SITE_URL + pagePath(locale, 'trail', p.slug),
          touristType: p.theme,
          itinerary: {
            '@type': 'ItemList',
            itemListElement: p.stops.map((s) => ({
              '@type': 'ListItem',
              position: s.seq,
              item: {
                '@type': 'TouristAttraction',
                name: pick(locale, s.name_sk, s.name_en),
                url: SITE_URL + pagePath(locale, 'place', s.slug),
                geo: { '@type': 'GeoCoordinates', latitude: s.lat, longitude: s.lon },
              },
            })),
          },
        }}
      />
      <header className="top">
        <Stripes />
        <p><Link prefetch={false} href={pagePath(locale, 'trails')}>{t.allTrails}</Link></p>
        <LangSwitch locale={locale} kind="trail" slug={p.slug} />
        <h1>{name}</h1>
        {summary && <p>{summary}</p>}
        <ShareButton url={SITE_URL + pagePath(locale, 'trail', p.slug)} title={name} texts={shareTexts(locale)} />
      </header>
      <main id="main" tabIndex={-1}>
        <dl className="facts">
          {p.length_km && (<><dt>{t.length}</dt><dd>≈ {p.length_km} km</dd></>)}
          <dt>{t.difficulty}</dt><dd>{difficultyLabel(p.difficulty, locale)}</dd>
          {p.mark && (<><dt>{t.waymark}</dt><dd>{p.mark}</dd></>)}
          <dt>{t.pilot}</dt><dd>{p.pilot_code}</dd>
        </dl>

        <section aria-label={t.trailMapAria}>
          <MapLoader
            texts={{ ...mapTexts(locale), toggles: t.mapTogglesNearby }}
            label={t.trailMap(name)}
            center={view.center}
            zoom={view.zoom}
            layers={[
              // okolie z dlaždíc (T4-03): pamiatky v okolí pod čiarou a zastávkami, až po priblížení;
              // cudzie trasy nie (nie sú v legende)
              ...surroundingsLayers(TILES_URL, { paths: [], poisMinZoom: SURROUNDINGS_MIN_ZOOM }),
              // geometria sa stiahne až po kliknutí na mapu (nie je v HTML) – app/geo/trasy/[file]/route.ts
              { id: 'path-line', kind: 'line', color: p.colour, dataUrl: withBasePath(`/geo/trasy/${pathLineFile(p.slug)}`) },
              { id: 'path-stops', kind: 'points', color: p.colour, data: stopsToGeoJSON(localizeStops(p, locale)), cluster: true },
            ]}
            // legenda (T3-10): čiara trasy, skupiny zastávok podľa kategórie (len tie, čo na trase sú), UNESCO
            legend={[
              { label: name, color: p.colour },
              // skupiny zastávok trasy (farba bodu); miesta v okolí z dlaždíc majú vlastné prepínače nižšie (T5-18)
              ...LEGEND_GROUPS.filter((g) => p.stops.some((s) => poiGroupOf(s.category).id === g.id)).map((g) => ({
                label: t.legendGroups[g.id],
                color: g.color,
                kind: 'point' as const,
              })),
              ...(p.stops.some((s) => s.unesco) ? [{ label: `⋆ ${t.unescoTitle}`, color: '#fff', unesco: true }] : []),
            ]}
            // T5-14: pešo / bicykel / auto – čiara, dĺžka a čas podľa profilu (varianty z T5-13)
            profiles={{
              layerId: 'path-line',
              title: t.trailProfile,
              note: t.trailProfileNote,
              options: trailProfiles(p).map((profile) => {
                const v = p.variants![profile];
                return {
                  id: profile,
                  label: t.trailProfiles[profile],
                  dataUrl: withBasePath(`/geo/trasy/${pathLineFile(p.slug, profile)}`),
                  facts: t.trailProfileFacts(formatLength(v.length_km, locale), formatDuration(v.duration_min, locale)),
                };
              }),
            }}
            toggles={
              TILES_URL
                ? LEGEND_GROUPS.map((g) => ({ id: poiGroupLayerId('sats', g.id), label: t.legendGroups[g.id], color: g.color, kind: 'point' as const }))
                : []
            }
          />
          <p className="note">{t.trailGeometryNote}</p>
        </section>

        <section>
          <h2>{t.stopsHeading}</h2>
          <ol className="stops" id="stop-list">
            {p.stops.map((s) => (
              <li key={s.slug}>
                <Link prefetch={false} href={pagePath(locale, 'place', s.slug)}>{pick(locale, s.name_sk, s.name_en)}</Link>
                {s.unesco && <span className="badge" title={t.unescoTitle}>UNESCO</span>}
              </li>
            ))}
          </ol>
          {/* T4-18: zastávky trasy ako východisko vlastného itinerára (odkaz funguje aj bez JS – otvorí plánovač) */}
          <p><Link prefetch={false} href={itineraryHref(pagePath(locale, 'itinerary'), p.stops.map((s) => s.slug))} id="trail-to-itinerary">{t.fromTrail}</Link></p>
        </section>

        <NearbyPois
          lat={first.lat}
          lon={first.lon}
          title={t.nearby(pick(locale, first.name_sk, first.name_en))}
          locale={locale}
          texts={nearbyTexts(locale)}
          placeHref={pagePath(locale, 'place', '__slug__')}
          exclude={first.slug}
        />

        <p className="note">{t.dataTeam(p.licence)}</p>
      </main>
    </>
  );
}

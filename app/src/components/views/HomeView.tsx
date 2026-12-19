// Úvodná stránka: hlavička, mapa (načíta sa po kliknutí), tematické trasy a zoznam vrcholov.
// Zoznamy sú v HTML už pri builde, takže ich vidia aj vyhľadávače bez JavaScriptu.
import type { Metadata } from 'next';
import Link from 'next/link';
import LangSwitch from '@/components/LangSwitch';
import MapLoader from '@/components/MapLoader';
import PlaceFilters from '@/components/PlaceFilters';
import { TILES_URL } from '@/lib/site';
import Stripes from '@/components/Stripes';
import { alternatesFor, mapTexts, pagePath, PLACE_FORMS, T, type Locale } from '@/lib/i18n';
import { socialMetadata } from '@/lib/og';
import type { FeatureCollection, PointFeature } from '@/lib/map';
import { LEGEND_GROUPS, PEAK_COLOR } from '@/lib/map/style';
import { poiGroupLayerId, surroundingsLayers } from '@/lib/map/surroundings';
import { getPaths, trailName } from '@/lib/paths';
import { getPeaks } from '@/lib/peaks';

export function homeMetadata(locale: Locale): Metadata {
  const t = T[locale];
  return {
    title: { absolute: t.homeTitle },
    description: t.homeDescription,
    alternates: alternatesFor(locale, 'home'),
    ...socialMetadata(locale, 'home', undefined, t.homeTitle, t.homeDescription, 'website'),
  };
}

export default function HomeView({ locale }: { locale: Locale }) {
  const t = T[locale];
  const peaks = getPeaks();
  const paths = getPaths();
  const peakLayer: FeatureCollection<PointFeature> = {
    type: 'FeatureCollection',
    features: peaks.map((p) => ({
      type: 'Feature',
      properties: { id: p.slug, name: p.name, label: `${p.name} – ${p.elevation} m` },
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    })),
  };

  return (
    <>
      <header className="top">
        <Stripes />
        <LangSwitch locale={locale} kind="home" />
        <h1>{t.homeH1}</h1>
        <p>{t.homeLead}</p>
        <nav className="nav" aria-label={t.mainNav}>
          <Link prefetch={false} href={pagePath(locale, 'trails')}>{t.trailsHeading}</Link>
          <Link prefetch={false} href={pagePath(locale, 'itinerary')}>{t.itineraryNav}</Link>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {/* filtre sú samostatný blok nad mapou – filtrujú zoznam miest, nie mapu (T4-14: predtým boli v regióne „Mapa vrcholov“) */}
        <PlaceFilters
          locale={locale}
          texts={{
            title: t.filtersTitle, category: t.filterCategory, region: t.filterRegion, all: t.filterAll, none: t.filterNone,
            found: t.filterFound, loading: t.filterLoading, places: PLACE_FORMS[locale],
          }}
          placeHref={pagePath(locale, 'place', '__slug__')}
        />
        <section id="map-section" aria-label={t.peaksMap}>
          <MapLoader
            texts={mapTexts(locale)}
            label={t.peaksMap}
            layers={[
              // trasy a miesta z vlastných dlaždíc (T3-09) pod vrcholmi, len ak ich nasadenie vyrobilo
              ...surroundingsLayers(TILES_URL),
              { id: 'peaks', kind: 'points', color: PEAK_COLOR, data: peakLayer, cluster: true },
            ]}
            // legenda (T3-10): trasy (farba čiary) a UNESCO len keď mapa kreslí trasy a miesta z dlaždíc
            legend={[
              ...(TILES_URL ? paths.map((p) => ({ label: trailName(p, locale), color: p.colour })) : []),
              ...(TILES_URL ? [{ label: `⋆ ${t.unescoTitle}`, color: '#fff', unesco: true }] : []),
            ]}
            // T5-18: vrcholy a skupiny miest sa dajú vypnúť (farba bodu = skupina, ako predtým v legende)
            toggles={[
              { id: 'peaks', label: t.legendPeaks, color: PEAK_COLOR, kind: 'point' as const },
              ...(TILES_URL
                ? LEGEND_GROUPS.map((g) => ({ id: poiGroupLayerId('sats', g.id), label: t.legendGroups[g.id], color: g.color, kind: 'point' as const }))
                : []),
            ]}
          />
        </section>
        <section className="paths-teaser">
          <h2>{t.trailsHeading}</h2>
          <ul id="home-path-list">
            {paths.map((p) => (
              <li key={p.slug}>
                <span className="swatch" style={{ background: p.colour }} aria-hidden="true" />
                <Link prefetch={false} href={pagePath(locale, 'trail', p.slug)}>{trailName(p, locale)}</Link>
                {` – ${t.stops(p.stops.length)}`}
              </li>
            ))}
          </ul>
        </section>
        <section className="peaks">
          <h2>{t.peaksHeading}</h2>
          <ul id="peak-list">
            {peaks.map((p) => (
              <li key={p.slug}>
                <Link prefetch={false} href={pagePath(locale, 'peak', p.slug)}>{p.name}</Link>
                {` – ${p.elevation} m`}
              </li>
            ))}
          </ul>
        </section>
      </main>
    </>
  );
}

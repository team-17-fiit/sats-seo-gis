// Plánovač výletu (T4-18, UC-4). Statická stránka v sitemap (SK /itinerar/, EN /en/itinerary/) s canonical
// bez query; samotný itinerár je v adrese (?i=…) a číta ho klientsky ItineraryPlanner.
// Do klienta ide len to, čo plánovač potrebuje (slug, názov, kategória, súradnice, adresa stránky).
import type { Metadata } from 'next';
import Link from 'next/link';
import ItineraryPlanner from '@/components/ItineraryPlanner';
import JsonLd from '@/components/JsonLd';
import LangSwitch from '@/components/LangSwitch';
import Stripes from '@/components/Stripes';
import { alternatesFor, itineraryTexts, pagePath, shareTexts, T, type Locale, mapTexts } from '@/lib/i18n';
import { socialMetadata } from '@/lib/og';
import { breadcrumbJsonLd, itineraryCrumbs } from '@/lib/breadcrumbs';
import { getPaths, trailName } from '@/lib/paths';
import { categoryLabel, getPois, poiName } from '@/lib/pois';
import { SITE_URL } from '@/lib/site';

export function itineraryMetadata(locale: Locale): Metadata {
  const t = T[locale];
  return {
    title: t.itineraryTitle,
    description: t.itineraryDescription,
    alternates: alternatesFor(locale, 'itinerary'),
    ...socialMetadata(locale, 'itinerary', undefined, t.itineraryTitle, t.itineraryDescription, 'website'),
  };
}

export default function ItineraryView({ locale }: { locale: Locale }) {
  const t = T[locale];
  const places = getPois().map((p) => ({
    slug: p.slug,
    name: poiName(p, locale),
    category: categoryLabel(p.category, locale),
    lat: p.lat,
    lon: p.lon,
    href: pagePath(locale, 'place', p.slug),
  }));
  const trails = getPaths().map((p) => ({ slug: p.slug, name: trailName(p, locale), stops: p.stops.map((s) => s.slug) }));
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(itineraryCrumbs(locale), SITE_URL)} />
      <header className="top">
        <Stripes />
        <p><Link prefetch={false} href={pagePath(locale, 'home')}>{t.home}</Link></p>
        <LangSwitch locale={locale} kind="itinerary" />
        <h1>{t.itineraryH1}</h1>
        <p>{t.itineraryLead}</p>
      </header>
      <main id="main" tabIndex={-1}>
        <ItineraryPlanner
          locale={locale}
          title={t.itineraryH1}
          places={places}
          trails={trails}
          texts={itineraryTexts(locale)}
          share={shareTexts(locale)}
          mapTexts={mapTexts(locale)}
        />
      </main>
    </>
  );
}

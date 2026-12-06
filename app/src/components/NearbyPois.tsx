'use client';
// Doplnkový blok z REST API: POI v okolí zastávky. Ak API nie je nastavené alebo nebeží,
// blok sa jednoducho nezobrazí – stránka ostáva plnohodnotná (static-first).
// T4-14 (ručná kontrola prístupnosti): názov a kategória v jazyku stránky (predtým vždy slovenský názov
// a surový kód „castle“ aj na SK stránke), vzdialenosť v miestnom formáte (0,8 km), bez samotného miesta
// (bolo v zozname s 0.0 km) a miesta s vlastnou stránkou sú odkazy.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API_URL, fetchPoisNear, type NearbyPoi } from '@/lib/api';
import { nearbyItems, type NearbyTexts } from '@/lib/nearby';

type Props = {
  lat: number;
  lon: number;
  title: string;
  locale: 'sk' | 'en';
  texts: NearbyTexts;
  /** URL stránky miesta so zástupným `__slug__` (vlastnú stránku majú miesta tieru 1). */
  placeHref: string;
  /** Miesto, ktorého stránka to je – v okolí sa neopakuje. */
  exclude?: string;
};

export default function NearbyPois({ lat, lon, title, locale, texts, placeHref, exclude }: Props) {
  const [pois, setPois] = useState<NearbyPoi[] | null>(null);

  useEffect(() => {
    if (!API_URL) return;
    const ctrl = new AbortController();
    fetchPoisNear(lat, lon, 5000, ctrl.signal)
      .then(setPois)
      .catch(() => setPois(null));
    return () => ctrl.abort();
  }, [lat, lon]);

  const items = pois ? nearbyItems(pois, { locale, texts, placeHref, exclude }) : [];
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="nearby-heading" className="nearby">
      <h2 id="nearby-heading">{title}</h2>
      <ul>
        {items.map((p) => (
          <li key={p.slug}>
            {p.href ? <Link prefetch={false} href={p.href} lang={p.lang}>{p.name}</Link> : <span lang={p.lang}>{p.name}</span>}
            <span className="muted"> · {p.category} · {p.distance}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

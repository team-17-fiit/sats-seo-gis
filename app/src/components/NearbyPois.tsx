// Blok „V okolí“ (T5-19): miesta v okolí sa vypočítajú pri builde zo snapshotu dlaždíc (nearbyStatic.ts),
// takže sú priamo v HTML stránky – fungujú na GitHub Pages bez API, offline aj pre vyhľadávače.
// Predtým sa sťahovali z REST API, ktoré na webe nie je nasadené, a blok sa nezobrazoval.
// T4-14 (ručná kontrola prístupnosti): názov a kategória v jazyku stránky, vzdialenosť v miestnom formáte,
// bez samotného miesta a miesta s vlastnou stránkou sú odkazy.
import Link from 'next/link';
import { nearbyItems, type NearbyTexts } from '@/lib/nearby';
import { nearbyPois } from '@/lib/nearbyStatic';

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
  const items = nearbyItems(nearbyPois(lat, lon, { exclude }), { locale, texts, placeHref, exclude });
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
      {/* bez .muted: opacity by odkazu znížila kontrast pod 4,5:1 (WCAG 1.4.3, ako .story-source) */}
      <p className="nearby-source">
        {texts.source}{' '}
        <a href="https://www.openstreetmap.org/copyright" rel="noopener">© OpenStreetMap contributors</a> (ODbL)
      </p>
    </section>
  );
}

// Položky bloku „V okolí“ (NearbyPois) v jazyku stránky – T4-14. Bez Reactu, aby sa dali testovať.
// Dáta počíta pri builde nearbyStatic.ts (T5-19).

/** Miesto v okolí (nearbyStatic.ts, T5-19; predtým z API /pois?near=). */
export type NearbyPoi = {
  slug: string;
  name_sk: string;
  name_en?: string | null;
  /** 1 = miesto má vlastnú stránku /miesta/<slug>/ */
  tier?: number;
  category: string;
  distance_m: number;
  licence: string;
};

export type NearbyTexts = { categories: Record<string, string>; numberLocale: string; /** úvod riadku so zdrojom (ODbL) */ source: string };

export type NearbyOptions = {
  locale: 'sk' | 'en';
  texts: NearbyTexts;
  /** URL stránky miesta so zástupným `__slug__` */
  placeHref: string;
  /** miesto, ktorého stránka to je – v okolí sa neopakuje */
  exclude?: string;
};

export type NearbyItem = { slug: string; name: string; lang?: string; category: string; distance: string; href: string | null };

/** Položky zoznamu v jazyku stránky – čistá funkcia, testuje sa bez prehliadača (nearby.test.ts). */
export function nearbyItems(pois: NearbyPoi[], { locale, texts, placeHref, exclude }: NearbyOptions): NearbyItem[] {
  const km = new Intl.NumberFormat(texts.numberLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return pois
    .filter((p) => p.slug !== exclude)
    .map((p) => {
      const en = locale === 'en' && p.name_en ? p.name_en : null;
      return {
        slug: p.slug,
        name: en ?? p.name_sk,
        // slovenský názov na anglickej stránke má lang="sk" (WCAG 3.1.2), aby ho čítačka nečítala po anglicky
        lang: locale === 'en' && !en ? 'sk' : undefined,
        category: texts.categories[p.category] ?? p.category,
        distance: `${km.format(p.distance_m / 1000)} km`,
        href: p.tier === 1 ? placeHref.replace('__slug__', p.slug) : null,
      };
    });
}

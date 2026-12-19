'use client';
// Filtre miest na úvodnej stránke (T4-17): kategória a kraj z REST API (T4-16). Ak API nie je nastavené
// alebo nebeží, blok sa nezobrazí – stránka ostáva plnohodnotná (static-first), (miesta v okolí už API nepotrebujú, T5-19).
// Prístupnosť (T4-14): výsledok ohlási krátky stavový riadok („Nájdené: 11 miest.“), ktorý je v DOM od začiatku;
// zoznam odkazov už nie je live región – čítačka predtým čítala celý zoznam (a prvú zmenu nemusela ohlásiť vôbec).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API_URL, fetchCategories, fetchFilteredPois, fetchRegions, type FilterOption, type FoundPoi } from '@/lib/api';
import { filterStatus } from '@/lib/filterStatus';
import type { PluralForms } from '@/lib/plural';

export type FilterTexts = {
  title: string;
  category: string;
  region: string;
  all: string;
  none: string;
  /** „Nájdené: {count}.“ – {count} = „11 miest“ */
  found: string;
  loading: string;
  places: PluralForms;
};

type Props = {
  locale: 'sk' | 'en';
  texts: FilterTexts;
  /** URL stránky miesta so zástupným `__slug__` (T1 miesta majú vlastnú stránku). */
  placeHref: string;
};

export default function PlaceFilters({ locale, texts, placeHref }: Props) {
  const [categories, setCategories] = useState<FilterOption[]>([]);
  const [regions, setRegions] = useState<FilterOption[]>([]);
  const [category, setCategory] = useState('');
  const [region, setRegion] = useState('');
  const [pois, setPois] = useState<FoundPoi[] | null>(null);
  const [loading, setLoading] = useState(false);
  const label = (o: FilterOption) => (locale === 'en' ? o.name_en : o.name_sk);

  useEffect(() => {
    if (!API_URL) return;
    fetchCategories().then(setCategories).catch(() => setCategories([]));
    fetchRegions().then(setRegions).catch(() => setRegions([]));
  }, []);

  useEffect(() => {
    if (!API_URL || (!category && !region)) {
      setPois(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    fetchFilteredPois({ category, region }, ctrl.signal)
      .then(setPois)
      .catch(() => setPois(null))
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [category, region]);

  if (!API_URL || categories.length === 0) return null;
  return (
    <section className="filters" aria-labelledby="filters-heading">
      <h2 id="filters-heading">{texts.title}</h2>
      <div className="filters-row">
        <label>
          {texts.category}
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{texts.all}</option>
            {categories.map((o) => <option key={o.code} value={o.code}>{label(o)}</option>)}
          </select>
        </label>
        <label>
          {texts.region}
          <select value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">{texts.all}</option>
            {regions.map((o) => <option key={o.code} value={o.code}>{label(o)}</option>)}
          </select>
        </label>
      </div>
      <p className="filters-status" aria-live="polite" aria-atomic="true" id="filters-status">
        {filterStatus(locale, texts, { active: Boolean(category || region), loading, count: pois?.length ?? null })}
      </p>
      {pois && pois.length > 0 && (
        <ul id="filters-results">
          {pois.map((p) => {
            const name = locale === 'en' ? p.name_en || p.name_sk : p.name_sk;
            return <li key={p.slug}>{p.tier === 1 ? <Link prefetch={false} href={placeHref.replace('__slug__', p.slug)}>{name}</Link> : name}</li>;
          })}
        </ul>
      )}
    </section>
  );
}

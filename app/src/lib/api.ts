// Tenký klient pre REST API (backend/, /api/v1). Používa sa len v prehliadači pre doplnkové dáta;
// SEO obsah stránok nikdy nezávisí od API (je vygenerovaný pri builde).
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '');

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

export function nearUrl(lat: number, lon: number, radius = 5000, base = API_URL): string {
  const params = new URLSearchParams({ near: `${lat.toFixed(5)},${lon.toFixed(5)}`, r: String(radius), limit: '10' });
  return `${base}/api/v1/pois?${params}`;
}

export async function fetchPoisNear(lat: number, lon: number, radius = 5000, signal?: AbortSignal): Promise<NearbyPoi[]> {
  if (!API_URL) return [];
  const res = await fetch(nearUrl(lat, lon, radius), { signal });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

/** Kategória alebo kraj pre filtre (/api/v1/categories, /api/v1/regions). */
export type FilterOption = { code: string; name_sk: string; name_en: string };

export type FoundPoi = { slug: string; name_sk: string; name_en: string | null; category: string; tier: number };

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

export const fetchCategories = (signal?: AbortSignal) => getJson<FilterOption[]>(`${API_URL}/api/v1/categories`, signal);
export const fetchRegions = (signal?: AbortSignal) => getJson<FilterOption[]>(`${API_URL}/api/v1/regions`, signal);

export function filterUrl(filters: { category?: string; region?: string }, base = API_URL): string {
  const params = new URLSearchParams({ limit: '100' });
  if (filters.category) params.set('category', filters.category);
  if (filters.region) params.set('region', filters.region);
  return `${base}/api/v1/pois?${params}`;
}

export const fetchFilteredPois = (filters: { category?: string; region?: string }, signal?: AbortSignal) =>
  getJson<FoundPoi[]>(filterUrl(filters), signal);

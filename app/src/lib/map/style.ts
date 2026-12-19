// Štýl mapy (T3-10): farby miest podľa skupiny kategórií a farba vrcholov.
// Jeden zdroj pravdy pre MapLibre, statický náhľad aj legendu pod mapou.
// Farby sa nesmú biť s farbami trás (paths.json: červená, fialová, oranžová, modrá, zelená, svetlomodrá,
// hnedá) ani s jantárovým okrajom UNESCO – kontroluje to style.test.ts.

export type PoiGroupId = 'heritage' | 'towns' | 'nature' | 'services' | 'other';

export type PoiGroup = { id: PoiGroupId; color: string; categories: readonly string[] };

export const POI_GROUPS: readonly PoiGroup[] = [
  // hrady, kostoly, kláštory a ďalšie pamiatky (T5-18: aj kategórie miest z OSM v dlaždiciach)
  { id: 'heritage', color: '#ad1457', categories: ['castle', 'church', 'monastery', 'ruins', 'manor', 'fort', 'memorial', 'monument', 'archaeological_site'] },
  // mestá, obce, múzeá a galérie
  { id: 'towns', color: '#546e7a', categories: ['town', 'village', 'museum'] },
  // prírodné miesta
  { id: 'nature', color: '#00796b', categories: ['nature', 'cave', 'gorge', 'lake', 'viewpoint', 'trailhead', 'peak', 'spring', 'waterfall', 'saddle'] },
  // služby pri trase – reštaurácie, ubytovanie, toalety… (T4-02: pripravené, kategórie pribudnú so story SATSS-115)
  { id: 'services', color: '#5e35b1', categories: [] },
  // kúpele, vinárstva, vodné diela, prístavy, turistické zariadenia a všetko ostatné
  { id: 'other', color: '#827717', categories: ['spa', 'winery', 'dam', 'port', 'attraction', 'hut', 'shelter', 'camp_site', 'picnic_site', 'drinking_water', 'zoo'] },
];

const OTHER = POI_GROUPS.find((g) => g.id === 'other') as PoiGroup;

/** Skupiny do legendy – len tie, ktoré už majú nejakú kategóriu (prázdna skupina by v legende mýlila). */
export const LEGEND_GROUPS: readonly PoiGroup[] = POI_GROUPS.filter((g) => g.categories.length > 0);

/** Vrcholy (Najvyššie vrcholy) – tmavé, aby sa nepliedli s červenou trasou Hlavná os. */
export const PEAK_COLOR = '#212121';

/** Skupina miesta podľa kategórie; neznáma kategória patrí do „ostatné“. */
export function poiGroupOf(category: string | null | undefined): PoiGroup {
  return POI_GROUPS.find((g) => category && g.categories.includes(category)) ?? OTHER;
}

/** MapLibre výraz pre farbu kruhu miesta podľa vlastnosti `category` (vrstva `pois` v PMTiles). */
export function poiColorExpression(): unknown[] {
  const pairs = POI_GROUPS.flatMap((g) => g.categories.flatMap((c) => [c, g.color]));
  return ['match', ['get', 'category'], ...pairs, OTHER.color];
}

/**
 * MapLibre filter miest jednej skupiny (T5-18: každá skupina je samostatná vrstva, aby sa dala vypnúť).
 * „Ostatné“ berie aj kategórie, ktoré nie sú v žiadnej skupine – žiadne miesto tak z mapy nezmizne.
 */
export function poiGroupFilter(id: PoiGroupId): unknown[] {
  if (id === 'other') {
    const listed = POI_GROUPS.filter((g) => g.id !== 'other').flatMap((g) => g.categories);
    return ['!', ['in', ['get', 'category'], ['literal', listed]]];
  }
  const group = POI_GROUPS.find((g) => g.id === id) as PoiGroup;
  return ['in', ['get', 'category'], ['literal', [...group.categories]]];
}

// Jazykové verzie webu (T2-14, S2-6). Slovenčina je predvolená a jej adresy sa nemenia;
// angličtina má vlastné adresy pod /en/ s anglickými segmentmi (lepšie pre vyhľadávanie v EN).
//   sk: /            /trasy/   /trasy/<slug>/       /miesta/<slug>/       /vrcholy/<slug>/
//   en: /en/         /en/trails/ /en/trails/<slug>/  /en/places/<slug>/    /en/peaks/<slug>/
//   itinerár (T4-18): /itinerar/  ·  /en/itinerary/   (zastávky sú v query ?i=…, pozri lib/itinerary.ts)
// Next.js pri `output: 'export'` nepodporuje vstavané i18n routovanie, preto je mapovanie tu.
import { plural, type PluralForms } from './plural';

export { plural, type PluralForms };

export type Locale = 'sk' | 'en';
export const LOCALES: Locale[] = ['sk', 'en'];
export const DEFAULT_LOCALE: Locale = 'sk';

/** Druh stránky – rovnaký obsah má v každom jazyku inú adresu. */
export type PageKind = 'home' | 'trails' | 'trail' | 'place' | 'peak' | 'itinerary';

const BASE: Record<Locale, Record<PageKind, string>> = {
  sk: { home: '/', trails: '/trasy/', trail: '/trasy/', place: '/miesta/', peak: '/vrcholy/', itinerary: '/itinerar/' },
  en: { home: '/en/', trails: '/en/trails/', trail: '/en/trails/', place: '/en/places/', peak: '/en/peaks/', itinerary: '/en/itinerary/' },
};

/** Hodnoty atribútu hreflang (BCP 47). */
export const HREFLANG: Record<Locale, string> = { sk: 'sk', en: 'en' };

/** Relatívna adresa stránky v danom jazyku (vždy s koncovou lomkou – trailingSlash: true). */
export function pagePath(locale: Locale, kind: PageKind, slug?: string): string {
  const base = BASE[locale][kind];
  return slug ? `${base}${slug}/` : base;
}

/** Mapa hreflang -> adresa pre všetky jazykové verzie + x-default (slovenčina). */
export function languageAlternates(kind: PageKind, slug?: string, siteUrl = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of LOCALES) out[HREFLANG[l]] = siteUrl + pagePath(l, kind, slug);
  out['x-default'] = siteUrl + pagePath(DEFAULT_LOCALE, kind, slug);
  return out;
}

/** Hodnota `alternates` pre Next.js Metadata: canonical + <link rel="alternate" hreflang>. */
export function alternatesFor(locale: Locale, kind: PageKind, slug?: string) {
  return { canonical: pagePath(locale, kind, slug), languages: languageAlternates(kind, slug) };
}

export const OG_LOCALE: Record<Locale, string> = { sk: 'sk_SK', en: 'en_GB' };

const SK_STOPS: PluralForms = { one: 'zastávka', few: 'zastávky', other: 'zastávok' };
const SK_TRAILS: PluralForms = { one: 'trasa', few: 'trasy', other: 'trás' };
const SK_THEMATIC_TRAILS: PluralForms = { one: 'tematická trasa', few: 'tematické trasy', other: 'tematických trás' };
const SK_PLACES: PluralForms = { one: 'miesto', few: 'miesta', other: 'miest' };
const SK_PEAKS: PluralForms = { one: 'vrchol', few: 'vrcholy', other: 'vrcholov' };
const EN_STOPS: PluralForms = { one: 'stop', other: 'stops' };
const EN_TRAILS: PluralForms = { one: 'trail', other: 'trails' };
const EN_THEMATIC_TRAILS: PluralForms = { one: 'thematic trail', other: 'thematic trails' };
const EN_PLACES: PluralForms = { one: 'place', other: 'places' };
const EN_PEAKS: PluralForms = { one: 'peak', other: 'peaks' };

/** „A, B a C“ / „A, B a ďalších 2“ – zoznam trás v slovenskej vete. */
function listSk(items: string[], more: number): string {
  const tail = more > 0 ? (more === 1 ? 'jednej ďalšej' : `ďalších ${more}`) : null;
  const all = tail ? [...items, tail] : items;
  return all.length === 1 ? all[0] : `${all.slice(0, -1).join(', ')} a ${all[all.length - 1]}`;
}

/** "A, B and C" – trail list in an English sentence. */
function listEn(items: string[]): string {
  return items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Texty rozhrania. Dátové texty (názvy, opisy) idú z dát – name_en, summary_en, description_en. */
const sk = {
  langName: 'Slovensky',
  switchTo: 'English',
  skipToContent: 'Preskočiť na obsah',
  toggleTheme: 'Prepnúť svetlú / tmavú tému',
  homeTitle: 'Aktívny turizmus na Slovensku – mapa vrcholov a trás',
  homeDescription:
    'Interaktívna mapa vrcholov a tematických trás Slovenska pre turistov a cyklistov. Rýchla, prehľadná a otvorená.',
  homeH1: 'Slovensko pešo a na bicykli',
  homeLead: 'Vrcholy, trasy a útulne na jednom mieste.',
  mainNav: 'Hlavná navigácia',
  peaksMap: 'Mapa vrcholov',
  legendPeaks: 'Vrcholy',
  mapToggles: 'Zobraziť na mape',
  mapTogglesNearby: 'Miesta v okolí',
  trailProfile: 'Spôsob presunu',
  trailProfiles: { foot: 'Pešo', bike: 'Na bicykli', car_fast: 'Autom po diaľnici', car_backroads: 'Autom po okreskách' },
  trailProfileFacts: (length: string, duration: string) => `Dĺžka ${length} · čas ${duration}`,
  trailProfileNote: 'Odhad času podľa typu cesty, bez zastávok a prestávok.',
  legendGroups: { heritage: 'Hrady a pamiatky', towns: 'Mestá a múzeá', nature: 'Príroda', services: 'Služby', other: 'Kúpele, víno a iné' },
  trailsHeading: 'Tematické trasy',
  stops: (n: number) => plural('sk', n, SK_STOPS),
  peaksHeading: 'Najvyššie vrcholy',
  trailsTitle: 'Tematické trasy po Slovensku',
  trailsDescription:
    'Sedem tematických trás: hlavná os Slovenska, vínna cesta, hrady na Váhu, Cesta Márie, divočina, cyklotrasy EuroVelo a múzeá.',
  trailsLead: 'Každá trasa je zoradený zoznam zastávok s jednou témou, farbou a pilotnou vlnou.',
  home: '← Domov',
  crumbHome: 'Domov',
  allTrails: '← Všetky trasy',
  backToMap: '← Späť na mapu',
  difficultyWord: 'obťažnosť',
  pilot: 'Pilot',
  length: 'Dĺžka',
  difficulty: 'Obťažnosť',
  waymark: 'Značenie',
  trailMap: (name: string) => `Mapa trasy ${name}`,
  trailMapAria: 'Mapa trasy',
  trailGeometryNote: 'Čiara ide po cestách a chodníkoch z OpenStreetMap; kde sa cesta nenájde, spája zastávky priamo.',
  stopsHeading: 'Zastávky',
  unescoTitle: 'Svetové dedičstvo UNESCO',
  nearby: (name: string) => `V okolí: ${name}`,
  filtersTitle: 'Filtre miest',
  filterCategory: 'Kategória',
  filterRegion: 'Kraj',
  filterAll: 'Všetky',
  filterNone: 'Žiadne miesto nezodpovedá filtru.',
  dataTeam: (licence: string) => `Dáta: tím SATS-SEO-GIS (${licence}). Podklad mapy © OpenStreetMap contributors.`,
  dataBy: (by: string, licence: string) => `Dáta: ${by} (${licence}). Podklad mapy © OpenStreetMap contributors.`,
  team: 'tím SATS-SEO-GIS',
  trailDescription: (summary: string, stops: number, difficulty: string) =>
    `${summary} ${plural('sk', stops, SK_STOPS)}, obťažnosť ${difficulty}.`,
  type: 'Typ',
  elevation: 'Výška',
  elevationValue: (m: number) => `${m} m n. m.`,
  coordinates: 'Súradnice',
  protectedArea: 'Chránené územie',
  heritageArea: 'Pamiatkové územie',
  openingHours: 'Otváracie hodiny',
  source: 'Zdroj',
  sources: 'Zdroje',
  photo: 'Foto',
  storyHeading: 'Príbeh miesta',
  tabInfo: 'Informácie',
  placeTabsAria: 'Obsah stránky miesta',
  showPhoto: 'Zobraziť obrázok',
  hidePhoto: 'Skryť obrázok',
  approx: '(približné)',
  placeMap: (name: string) => `Mapa: ${name}`,
  placeMapAria: 'Mapa miesta',
  onTrails: 'Na trasách',
  showOnOsm: 'Zobraziť na OpenStreetMap',
  country: 'Slovensko',
  ogTrail: 'Tematická trasa',
  ogPeak: 'Vrchol',
  ogOnTrail: (trail: string) => `Na trase ${trail}`,
  ogHome: (trails: number, places: number, peaks: number) =>
    [plural('sk', trails, SK_THEMATIC_TRAILS), plural('sk', places, SK_PLACES), plural('sk', peaks, SK_PEAKS)].join(' · '),
  ogTrails: (trails: number, stops: number) =>
    `${plural('sk', trails, SK_TRAILS)} · ${plural('sk', stops, SK_STOPS)} po celom Slovensku`,
  ogTrailFacts: (km: number | null, stops: number, difficulty: string) =>
    [km ? `~${km} km` : null, plural('sk', stops, SK_STOPS), `obťažnosť ${difficulty}`].filter(Boolean).join(' · '),
  ogElevation: (m: number) => `${m} m n. m.`,
  peakTitle: (name: string, m: number) => `${name} – vrchol, ${m} m n. m.`,
  peakDescription: (name: string, m: number) =>
    `${name} – vrchol s výškou ${m} m n. m. na Slovensku. Poloha na mape, GPS súradnice a odkaz na OpenStreetMap.`,
  placeTitleWithCategory: (name: string, category: string) => `${name} – ${category}`,
  placeMore: 'Poloha na mape, súradnice a súvisiace trasy.',
  /** `more` = počet ďalších trás, ktoré sa do opisu nezmestili (meta description ≤ 160 znakov). */
  placeFallback: (name: string, category: string, unesco: boolean, trails: string[], more = 0) =>
    [`${name} – ${category} na Slovensku${unesco ? ', pamiatka UNESCO' : ''}`,
      ...(trails.length ? [trails.length + more === 1 ? `Zastávka na trase ${trails[0]}` : `Zastávka na trasách ${listSk(trails, more)}`] : [])].join('. ') + '.',
  mapLoad: 'Zobraziť interaktívnu mapu',
  mapLoading: 'Načítavam mapu…',
  mapError: 'Mapu sa nepodarilo načítať – skúsiť znova',
  mapLegend: 'Legenda',
  // prístupnosť mapy (T4-14): ohlásenie po načítaní a popisy ovládania MapLibre
  mapReady: 'Mapa je načítaná. Posúvate ju šípkami, približujete klávesmi plus a mínus. Miesta z mapy sú aj v zoznamoch na stránke.',
  mapReadyStatic: 'Zobrazený je náhľad mapy. Miesta z mapy sú aj v zoznamoch na stránke.',
  mapZoomIn: 'Priblížiť',
  mapZoomOut: 'Oddialiť',
  mapResetBearing: 'Otočiť mapu na sever',
  mapAttribution: 'Zobraziť zdroje mapy',
  mapClosePopup: 'Zavrieť',
  // vlastné miesta na mape (T5-15, S5-6)
  myPlacesHeading: 'Moje miesta',
  myPlacesAdd: 'Pridať miesto',
  myPlacesHint: 'Kliknite do mapy, alebo mapu posuňte šípkami a stlačte Pridať sem.',
  myPlacesAddHere: 'Pridať sem',
  myPlacesCancel: 'Zrušiť',
  myPlacesNew: 'Nové miesto',
  myPlacesEdit: 'Premenovať miesto',
  myPlacesName: 'Názov miesta',
  myPlacesSave: 'Uložiť',
  myPlacesRename: 'Premenovať',
  myPlacesDelete: 'Zmazať',
  myPlacesDefault: 'Moje miesto {n}',
  myPlacesAdded: 'Miesto {name} je pridané. Moje miesta: {count}.',
  myPlacesRenamed: 'Miesto je premenované na {name}.',
  myPlacesRemoved: 'Miesto {name} je zmazané. Moje miesta: {count}.',
  myPlacesCancelled: 'Pridávanie miesta je zrušené.',
  myPlacesFull: 'Môžete mať najviac {max} miest. Ak chcete pridať ďalšie, niektoré zmažte.',
  myPlacesNote: 'Miesta sú uložené v tomto prehliadači. Do iného zariadenia ich pošlete tlačidlom Zdieľať.',
  myPlacesNotSaved: 'Prehliadač nepovolil uloženie, miesta po obnovení stránky zmiznú. Zachovať si ich môžete odkazom cez Zdieľať.',
  myPlacesSaved: 'Moje miesta: {count}. Zobrazia sa po načítaní mapy.',
  myPlacesShareTitle: 'Moje miesta na mape',
  myPlacesShareLabel: 'Odkaz na moje miesta',
  myPlacesFromLink: 'Z odkazu pribudli miesta: {count}. Moje miesta: {total}.',
  myPlacesFromLinkKnown: 'Miesta z odkazu už medzi svojimi máte.',
  myPlacesFromLinkFull: 'Miesta z odkazu, ktoré sa nezmestili: {count}. Môžete mať najviac {max} miest.',
  myPlacesFromLinkInvalid: 'Odkaz neobsahuje žiadne platné miesto.',
  filterFound: 'Nájdené: {count}.',
  filterLoading: 'Hľadám miesta…',
  share: 'Zdieľať',
  shareCopied: 'Odkaz je skopírovaný.',
  shareFailed: 'Odkaz sa nepodarilo skopírovať, skopírujte ho ručne.',
  shareUrlLabel: 'Odkaz na túto stránku',
  // itinerár (T4-18)
  itineraryNav: 'Plánovač výletu',
  itineraryTitle: 'Plánovač výletu po Slovensku',
  itineraryDescription:
    'Poskladajte si výlet z hradov, múzeí, kúpeľov a prírody na tematických trasách Slovenska. Itinerár sa uloží do odkazu, ktorý môžete poslať ďalej.',
  itineraryH1: 'Plánovač výletu',
  itineraryLead: 'Vyberte miesta alebo zastávky celej trasy, zoraďte ich a pošlite odkaz. Itinerár je uložený v adrese stránky – bez registrácie.',
  fromTrail: 'Naplánovať výlet z tejto trasy',
  itineraryAdd: 'Pridať do itinerára',
  itineraryPlace: 'Miesto',
  itineraryPlaceButton: 'Pridať miesto',
  itineraryTrail: 'Zastávky trasy',
  itineraryTrailButton: 'Pridať zastávky trasy',
  itineraryChoose: '– vyberte –',
  itineraryHeading: 'Môj itinerár',
  itineraryEmpty: 'Itinerár je zatiaľ prázdny. Pridajte miesto alebo zastávky celej trasy.',
  itineraryUp: 'Vyššie',
  itineraryDown: 'Nižšie',
  itineraryRemove: 'Odobrať',
  itineraryClear: 'Vymazať itinerár',
  itineraryShareLabel: 'Odkaz na itinerár',
  itineraryMap: 'Mapa itinerára',
  itineraryMapHint: 'Kliknutím do mapy pridáte vlastnú zastávku (pin).',
  itineraryPinDraft: 'Nová zastávka',
  itineraryPinName: 'Názov (nepovinný)',
  itineraryInsertAt: 'Zaradiť',
  itineraryAtStart: 'na začiatok',
  itineraryAtEnd: 'na koniec',
  itineraryAfter: 'za {pos}. {name}',
  itineraryAddPin: 'Pridať zastávku',
  itineraryCancel: 'Zrušiť',
  itineraryPinAdded: 'Zastávka {name} pridaná na {pos}. miesto z {total}.',
  itineraryRouteLoading: 'Počítam trasu po cestách…',
  itineraryRoute: 'Po cestách {km} km · {time}',
  itineraryRouteOffline: 'Trasu po cestách sa nepodarilo vypočítať (bez siete?). Na mape je priamka.',
  itineraryRouteStraight: 'Medzi niektorými zastávkami cesta nevedie, tam je priamka.',
  // hlásenia plánovača: {count} = „3 miesta“, {name} = názov miesta; dosadí ich klient (lib/plural.ts)
  itinerarySummaryKm: '{count} · ≈ {km} km vzdušnou čiarou',
  itineraryAdded: '{name} je v itinerári ({count}).',
  itineraryAddedMany: 'Pridané zastávky trasy: {added}. V itinerári je {count}.',
  itineraryAlready: '{name} už v itinerári je.',
  itineraryFull: 'Itinerár má najviac {max} zastávok.',
  itineraryRemoved: '{name} je odobraté z itinerára (zostáva {count}).',
  itineraryMoved: '{name} je teraz {pos}. z {total}.',
  itineraryCleared: 'Itinerár je vymazaný.',
  itineraryReverse: 'Otočiť smer',
  itineraryMyPlace: 'Moje miesto',
  itineraryMyPlaceButton: 'Pridať moje miesto',
  itineraryPin: 'vlastný bod',
  itineraryProfile: 'Spôsob presunu',
  itineraryFoot: 'Pešo',
  itineraryBike: 'Na bicykli',
  itineraryProfileChanged: 'Spôsob presunu: {profile}.',
  itineraryReversed: 'Smer je otočený: začiatok {first}, koniec {last}.',
  itineraryLoaded: 'Itinerár z odkazu: {count}.',
  itineraryDropped: 'Niektoré miesta z odkazu sme nenašli a vynechali (počet: {dropped}).',
  ogItinerary: 'Itinerár v odkaze',
};

export type Dict = typeof sk;

const en: Dict = {
  langName: 'English',
  switchTo: 'Slovensky',
  skipToContent: 'Skip to content',
  toggleTheme: 'Switch light / dark theme',
  homeTitle: 'Active tourism in Slovakia – map of peaks and trails',
  homeDescription:
    'Interactive map of peaks and thematic trails in Slovakia for hikers and cyclists. Fast, clear and open.',
  homeH1: 'Slovakia on foot and by bike',
  homeLead: 'Peaks, trails and shelters in one place.',
  mainNav: 'Main navigation',
  peaksMap: 'Map of peaks',
  legendPeaks: 'Peaks',
  mapToggles: 'Show on the map',
  mapTogglesNearby: 'Places nearby',
  trailProfile: 'Getting around',
  trailProfiles: { foot: 'On foot', bike: 'By bike', car_fast: 'By car (motorways)', car_backroads: 'By car (back roads)' },
  trailProfileFacts: (length: string, duration: string) => `Length ${length} · time ${duration}`,
  trailProfileNote: 'Time estimated from the road types, without stops or breaks.',
  legendGroups: { heritage: 'Castles and heritage', towns: 'Towns and museums', nature: 'Nature', services: 'Services', other: 'Spas, wine and more' },
  trailsHeading: 'Thematic trails',
  stops: (n: number) => plural('en', n, EN_STOPS),
  peaksHeading: 'Highest peaks',
  trailsTitle: 'Thematic trails across Slovakia',
  trailsDescription:
    'Seven thematic trails: the main spine of Slovakia, the wine route, castles along the Váh, the Way of Mary, wilderness, EuroVelo cycle routes and museums.',
  trailsLead: 'Each trail is an ordered list of stops with one theme, colour and pilot wave.',
  home: '← Home',
  crumbHome: 'Home',
  allTrails: '← All trails',
  backToMap: '← Back to the map',
  difficultyWord: 'difficulty',
  pilot: 'Pilot',
  length: 'Length',
  difficulty: 'Difficulty',
  waymark: 'Waymarks',
  trailMap: (name: string) => `Map of the trail ${name}`,
  trailMapAria: 'Trail map',
  trailGeometryNote: 'The line follows OpenStreetMap roads and paths; where no way is found, it joins the stops directly.',
  stopsHeading: 'Stops',
  unescoTitle: 'UNESCO World Heritage',
  nearby: (name: string) => `Nearby: ${name}`,
  filtersTitle: 'Place filters',
  filterCategory: 'Category',
  filterRegion: 'Region',
  filterAll: 'All',
  filterNone: 'No place matches the filter.',
  dataTeam: (licence: string) => `Data: SATS-SEO-GIS team (${licence}). Base map © OpenStreetMap contributors.`,
  dataBy: (by: string, licence: string) => `Data: ${by} (${licence}). Base map © OpenStreetMap contributors.`,
  team: 'SATS-SEO-GIS team',
  trailDescription: (summary: string, stops: number, difficulty: string) =>
    `${summary} ${plural('en', stops, EN_STOPS)}, ${difficulty} difficulty.`,
  type: 'Type',
  elevation: 'Elevation',
  elevationValue: (m: number) => `${m} m a.s.l.`,
  coordinates: 'Coordinates',
  protectedArea: 'Protected area',
  heritageArea: 'Heritage area',
  openingHours: 'Opening hours',
  source: 'Source',
  sources: 'Sources',
  photo: 'Photo',
  storyHeading: 'Story of the place',
  tabInfo: 'Information',
  placeTabsAria: 'Place page content',
  showPhoto: 'Show image',
  hidePhoto: 'Hide image',
  approx: '(approximate)',
  placeMap: (name: string) => `Map: ${name}`,
  placeMapAria: 'Map of the place',
  onTrails: 'On the trails',
  showOnOsm: 'Show on OpenStreetMap',
  country: 'Slovakia',
  ogTrail: 'Thematic trail',
  ogPeak: 'Peak',
  ogOnTrail: (trail: string) => `On the ${trail} trail`,
  ogHome: (trails: number, places: number, peaks: number) =>
    [plural('en', trails, EN_THEMATIC_TRAILS), plural('en', places, EN_PLACES), plural('en', peaks, EN_PEAKS)].join(' · '),
  ogTrails: (trails: number, stops: number) =>
    `${plural('en', trails, EN_TRAILS)} · ${plural('en', stops, EN_STOPS)} across Slovakia`,
  ogTrailFacts: (km: number | null, stops: number, difficulty: string) =>
    [km ? `~${km} km` : null, plural('en', stops, EN_STOPS), `${difficulty} difficulty`].filter(Boolean).join(' · '),
  ogElevation: (m: number) => `${m} m a.s.l.`,
  peakTitle: (name: string, m: number) => `${name} – peak, ${m} m a.s.l.`,
  peakDescription: (name: string, m: number) =>
    `${name}, a peak in Slovakia ${m} m above sea level. Location on the map, GPS coordinates and a link to OpenStreetMap.`,
  placeTitleWithCategory: (name: string, category: string) => `${name} – ${category} in Slovakia`,
  placeMore: 'Location on the map, coordinates and related trails.',
  placeFallback: (name: string, category: string, unesco: boolean, trails: string[], more = 0) =>
    [`${name} – ${category} in Slovakia${unesco ? ', UNESCO World Heritage site' : ''}`,
      ...(trails.length ? [`A stop on the ${listEn(trails)} trail${trails.length > 1 ? 's' : ''}${more ? ` and ${more} more` : ''}`] : [])].join('. ') + '.',
  mapLoad: 'Show interactive map',
  mapLoading: 'Loading the map…',
  mapError: 'The map could not be loaded – try again',
  mapLegend: 'Legend',
  mapReady: 'The map is loaded. Move it with the arrow keys, zoom with plus and minus. The places on the map are also listed on the page.',
  mapReadyStatic: 'A preview of the map is shown. The places on the map are also listed on the page.',
  mapZoomIn: 'Zoom in',
  mapZoomOut: 'Zoom out',
  mapResetBearing: 'Turn the map to north',
  mapAttribution: 'Show map sources',
  mapClosePopup: 'Close',
  myPlacesHeading: 'My places',
  myPlacesAdd: 'Add a place',
  myPlacesHint: 'Click the map, or move it with the arrow keys and press Add here.',
  myPlacesAddHere: 'Add here',
  myPlacesCancel: 'Cancel',
  myPlacesNew: 'New place',
  myPlacesEdit: 'Rename place',
  myPlacesName: 'Place name',
  myPlacesSave: 'Save',
  myPlacesRename: 'Rename',
  myPlacesDelete: 'Delete',
  myPlacesDefault: 'My place {n}',
  myPlacesAdded: '{name} added. My places: {count}.',
  myPlacesRenamed: 'Place renamed to {name}.',
  myPlacesRemoved: '{name} deleted. My places: {count}.',
  myPlacesCancelled: 'Adding a place cancelled.',
  myPlacesFull: 'You can have up to {max} places. Delete one to add another.',
  myPlacesNote: 'Your places are saved in this browser. To get them on another device, use Share.',
  myPlacesNotSaved: 'This browser does not allow saving, so your places disappear when you reload the page. Use Share to keep them as a link.',
  myPlacesSaved: 'My places: {count}. They appear when the map loads.',
  myPlacesShareTitle: 'My places on the map',
  myPlacesShareLabel: 'Link to my places',
  myPlacesFromLink: 'Places added from the link: {count}. My places: {total}.',
  myPlacesFromLinkKnown: 'You already have the places from this link.',
  myPlacesFromLinkFull: 'Places from the link that did not fit: {count}. You can have up to {max} places.',
  myPlacesFromLinkInvalid: 'The link contains no valid place.',
  filterFound: 'Found: {count}.',
  filterLoading: 'Searching for places…',
  share: 'Share',
  shareCopied: 'Link copied.',
  shareFailed: 'The link could not be copied, please copy it manually.',
  shareUrlLabel: 'Link to this page',
  itineraryNav: 'Trip planner',
  itineraryTitle: 'Trip planner for Slovakia',
  itineraryDescription:
    'Put together a trip from castles, museums, spas and nature on the thematic trails of Slovakia. The itinerary is saved in a link you can pass on.',
  itineraryH1: 'Trip planner',
  itineraryLead: 'Pick places or the stops of a whole trail, put them in order and send the link. The itinerary is stored in the page address – no sign-up.',
  fromTrail: 'Plan a trip from this trail',
  itineraryAdd: 'Add to itinerary',
  itineraryPlace: 'Place',
  itineraryPlaceButton: 'Add place',
  itineraryTrail: 'Stops of a trail',
  itineraryTrailButton: 'Add trail stops',
  itineraryChoose: '– choose –',
  itineraryHeading: 'My itinerary',
  itineraryEmpty: 'The itinerary is empty. Add a place or the stops of a whole trail.',
  itineraryUp: 'Up',
  itineraryDown: 'Down',
  itineraryRemove: 'Remove',
  itineraryClear: 'Clear itinerary',
  itineraryShareLabel: 'Link to the itinerary',
  itineraryMap: 'Itinerary map',
  itineraryMapHint: 'Click the map to add your own stop (pin).',
  itineraryPinDraft: 'New stop',
  itineraryPinName: 'Name (optional)',
  itineraryInsertAt: 'Insert',
  itineraryAtStart: 'at the start',
  itineraryAtEnd: 'at the end',
  itineraryAfter: 'after {pos}. {name}',
  itineraryAddPin: 'Add stop',
  itineraryCancel: 'Cancel',
  itineraryPinAdded: 'Stop {name} added as {pos} of {total}.',
  itineraryRouteLoading: 'Calculating the route along roads…',
  itineraryRoute: 'Along roads {km} km · {time}',
  itineraryRouteOffline: 'The route along roads could not be calculated (offline?). The map shows a straight line.',
  itineraryRouteStraight: 'Some stops are not connected by a road; a straight line is shown there.',
  itinerarySummaryKm: '{count} · ≈ {km} km as the crow flies',
  itineraryAdded: '{name} added ({count} in the itinerary).',
  itineraryAddedMany: 'Trail stops added: {added}. The itinerary has {count}.',
  itineraryAlready: '{name} is already in the itinerary.',
  itineraryFull: 'An itinerary has at most {max} stops.',
  itineraryRemoved: '{name} removed ({count} left).',
  itineraryMoved: '{name} is now {pos} of {total}.',
  itineraryCleared: 'The itinerary is cleared.',
  itineraryReverse: 'Reverse direction',
  itineraryMyPlace: 'My place',
  itineraryMyPlaceButton: 'Add my place',
  itineraryPin: 'own point',
  itineraryProfile: 'Getting around',
  itineraryFoot: 'On foot',
  itineraryBike: 'By bike',
  itineraryProfileChanged: 'Getting around: {profile}.',
  itineraryReversed: 'Direction reversed: starts at {first}, ends at {last}.',
  itineraryLoaded: 'Itinerary from the link: {count}.',
  itineraryDropped: 'Some places from the link could not be found and were left out ({dropped}).',
  ogItinerary: 'Itinerary in a link',
};

export const T: Record<Locale, Dict> = { sk, en };

/** Text v jazyku stránky s náhradou za slovenčinu, ak preklad v dátach chýba. */
export function pick(locale: Locale, skText: string, enText: string | null | undefined): string {
  return locale === 'en' && enText ? enText : skText;
}

/** Texty tlačidla mapy pre MapLoader (posielajú sa ako props). */
/** Texty tlačidla Zdieľať (T4-19) – klientsky komponent dostane len tieto, nie celý slovník. */
export function shareTexts(locale: Locale) {
  const t = T[locale];
  return { button: t.share, copied: t.shareCopied, failed: t.shareFailed, urlLabel: t.shareUrlLabel };
}

/** Texty plánovača itinerára (T4-18) – klientsky komponent dostane len tieto (iba reťazce, dajú sa poslať ako props). */
export function itineraryTexts(locale: Locale) {
  const t = T[locale];
  return {
    add: t.itineraryAdd,
    place: t.itineraryPlace,
    placeButton: t.itineraryPlaceButton,
    trail: t.itineraryTrail,
    trailButton: t.itineraryTrailButton,
    choose: t.itineraryChoose,
    heading: t.itineraryHeading,
    empty: t.itineraryEmpty,
    up: t.itineraryUp,
    down: t.itineraryDown,
    remove: t.itineraryRemove,
    clear: t.itineraryClear,
    summaryKm: t.itinerarySummaryKm,
    added: t.itineraryAdded,
    addedMany: t.itineraryAddedMany,
    already: t.itineraryAlready,
    full: t.itineraryFull,
    removed: t.itineraryRemoved,
    moved: t.itineraryMoved,
    cleared: t.itineraryCleared,
    reverse: t.itineraryReverse,
    myPlace: t.itineraryMyPlace,
    myPlaceButton: t.itineraryMyPlaceButton,
    pin: t.itineraryPin,
    pinDefault: t.myPlacesDefault,
    profile: t.itineraryProfile,
    profiles: { foot: t.itineraryFoot, bike: t.itineraryBike },
    profileChanged: t.itineraryProfileChanged,
    reversed: t.itineraryReversed,
    loaded: t.itineraryLoaded,
    dropped: t.itineraryDropped,
    shareLabel: t.itineraryShareLabel,
    // T5-23: mapa s pinmi a trasou po cestách
    map: t.itineraryMap,
    mapHint: t.itineraryMapHint,
    pinDraft: t.itineraryPinDraft,
    pinName: t.itineraryPinName,
    insertAt: t.itineraryInsertAt,
    atStart: t.itineraryAtStart,
    atEnd: t.itineraryAtEnd,
    after: t.itineraryAfter,
    addPin: t.itineraryAddPin,
    cancel: t.itineraryCancel,
    pinAdded: t.itineraryPinAdded,
    routeLoading: t.itineraryRouteLoading,
    route: t.itineraryRoute,
    routeOffline: t.itineraryRouteOffline,
    routeStraight: t.itineraryRouteStraight,
    /** tvary slova „miesto“ pre {count} */
    places: locale === 'en' ? EN_PLACES : SK_PLACES,
  };
}

export function mapTexts(locale: Locale) {
  const t = T[locale];
  return {
    load: t.mapLoad,
    loading: t.mapLoading,
    error: t.mapError,
    legend: t.mapLegend,
    toggles: t.mapToggles,
    ready: t.mapReady,
    readyStatic: t.mapReadyStatic,
    ui: { zoomIn: t.mapZoomIn, zoomOut: t.mapZoomOut, resetBearing: t.mapResetBearing, attribution: t.mapAttribution, closePopup: t.mapClosePopup },
    myPlaces: myPlacesTexts(locale),
  };
}

/** Texty vlastných miest na mape (T5-15) – len reťazce, idú do klientskeho komponentu ako props. */
export function myPlacesTexts(locale: Locale) {
  const t = T[locale];
  return {
    heading: t.myPlacesHeading,
    add: t.myPlacesAdd,
    hint: t.myPlacesHint,
    addHere: t.myPlacesAddHere,
    cancel: t.myPlacesCancel,
    newPlace: t.myPlacesNew,
    edit: t.myPlacesEdit,
    name: t.myPlacesName,
    save: t.myPlacesSave,
    rename: t.myPlacesRename,
    remove: t.myPlacesDelete,
    defaultName: t.myPlacesDefault,
    added: t.myPlacesAdded,
    renamed: t.myPlacesRenamed,
    removed: t.myPlacesRemoved,
    cancelled: t.myPlacesCancelled,
    full: t.myPlacesFull,
    note: t.myPlacesNote,
    notSaved: t.myPlacesNotSaved,
    saved: t.myPlacesSaved,
    shareTitle: t.myPlacesShareTitle,
    share: { ...shareTexts(locale), urlLabel: t.myPlacesShareLabel },
    fromLink: t.myPlacesFromLink,
    fromLinkKnown: t.myPlacesFromLinkKnown,
    fromLinkFull: t.myPlacesFromLinkFull,
    fromLinkInvalid: t.myPlacesFromLinkInvalid,
  };
}

/** Tvary slova „miesto“ – pre počty v klientskych komponentoch (lib/plural.ts). */
export const PLACE_FORMS: Record<Locale, PluralForms> = { sk: SK_PLACES, en: EN_PLACES };

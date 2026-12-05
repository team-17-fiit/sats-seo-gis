// Zdroje obohatených údajov na stránke miesta (kap. 4.4: každý údaj nesie zdroj a licenciu; tab. R.1: CC BY a ODbL
// vyžadujú atribúciu). Kódy zodpovedajú canonical.source – každé z týchto polí plní práve jeden loader.
import type { Locale } from './i18n';

export type SourceCode = 'wikidata' | 'sopsr' | 'pusr' | 'osm';

export type Source = { name: Record<Locale, string>; url: string; licence: string };

export const SOURCES: Record<SourceCode, Source> = {
  wikidata: { name: { sk: 'Wikidata', en: 'Wikidata' }, url: 'https://www.wikidata.org/', licence: 'CC0' },
  sopsr: {
    name: { sk: 'ŠOP SR', en: 'State Nature Conservancy SR' },
    url: 'https://www.sopsr.sk/',
    licence: 'CC BY 4.0',
  },
  pusr: {
    name: { sk: 'Pamiatkový úrad SR', en: 'Monuments Board SR' },
    url: 'https://www.pamiatky.sk/online-sluzby/poskytovanie-udajov',
    licence: 'CC BY 4.0',
  },
  osm: {
    name: { sk: '© OpenStreetMap contributors', en: '© OpenStreetMap contributors' },
    url: 'https://www.openstreetmap.org/copyright',
    licence: 'ODbL',
  },
};

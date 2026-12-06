// Ručná kontrola prístupnosti (T4-14) – logika opráv, ktoré sa dajú overiť bez prehliadača.
// Prehliadačové časti (fokus po načítaní mapy, ovládanie klávesnicou) sú v tests/a11y.spec.js.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterStatus } from './filterStatus';
import { mapTexts, PLACE_FORMS, T } from './i18n';
import { localeFor } from './map/mapLocale';
import { nearbyItems } from './nearby';
import { nearbyTexts } from './pois';

const POIS = [
  { slug: 'devin', name_sk: 'Devín a sútok Dunaja s Moravou', name_en: 'Devín castle and Danube confluence', tier: 1, category: 'castle', distance_m: 0, licence: 'CC-BY-4.0' },
  { slug: 'sandberg', name_sk: 'Sandberg', name_en: null, tier: 2, category: 'nature', distance_m: 1234, licence: 'ODbL' },
];

describe('V okolí (NearbyPois)', () => {
  it('SK: slovenská kategória, desatinná čiarka, bez samotného miesta, odkaz len na miesto so stránkou', () => {
    const items = nearbyItems(POIS, { locale: 'sk', texts: nearbyTexts('sk'), placeHref: '/miesta/__slug__/', exclude: 'devin' });
    expect(items).toEqual([{ slug: 'sandberg', name: 'Sandberg', lang: undefined, category: 'príroda', distance: '1,2 km', href: null }]);
  });

  it('EN: anglický názov a kategória; slovenský názov bez prekladu má lang="sk"', () => {
    const items = nearbyItems(POIS, { locale: 'en', texts: nearbyTexts('en'), placeHref: '/en/places/__slug__/' });
    expect(items[0]).toMatchObject({ name: 'Devín castle and Danube confluence', lang: undefined, category: 'castle', distance: '0.0 km', href: '/en/places/devin/' });
    expect(items[1]).toMatchObject({ name: 'Sandberg', lang: 'sk', category: 'nature site', distance: '1.2 km' });
  });

  it('neznámy kód kategórie z API sa zobrazí tak, ako prišiel (nič nezmizne)', () => {
    const [item] = nearbyItems([{ ...POIS[1], category: 'novy-kod' }], { locale: 'sk', texts: nearbyTexts('sk'), placeHref: '/miesta/__slug__/' });
    expect(item.category).toBe('novy-kod');
  });
});

describe('stavový riadok filtrov (PlaceFilters)', () => {
  const sk = { found: T.sk.filterFound, none: T.sk.filterNone, loading: T.sk.filterLoading, places: PLACE_FORMS.sk };
  it('bez filtra mlčí, počas hľadania hlási hľadanie, potom počet s tvarom slova', () => {
    expect(filterStatus('sk', sk, { active: false, loading: false, count: null })).toBe('');
    expect(filterStatus('sk', sk, { active: true, loading: true, count: null })).toBe('Hľadám miesta…');
    expect(filterStatus('sk', sk, { active: true, loading: false, count: 1 })).toBe('Nájdené: 1 miesto.');
    expect(filterStatus('sk', sk, { active: true, loading: false, count: 3 })).toBe('Nájdené: 3 miesta.');
    expect(filterStatus('sk', sk, { active: true, loading: false, count: 11 })).toBe('Nájdené: 11 miest.');
    expect(filterStatus('sk', sk, { active: true, loading: false, count: 0 })).toBe(T.sk.filterNone);
  });

  it('EN', () => {
    const en = { found: T.en.filterFound, none: T.en.filterNone, loading: T.en.filterLoading, places: PLACE_FORMS.en };
    expect(filterStatus('en', en, { active: true, loading: false, count: 1 })).toBe('Found: 1 place.');
  });
});

describe('texty MapLibre v jazyku stránky', () => {
  it('SK stránka: canvas má slovenský názov mapy, tlačidlá slovenské popisy', () => {
    const loc = localeFor({ center: [19, 48], zoom: 7, label: 'Mapa trasy Cesta Márie', ui: mapTexts('sk').ui });
    expect(loc).toMatchObject({
      'Map.Title': 'Mapa trasy Cesta Márie',
      'NavigationControl.ZoomIn': 'Priblížiť',
      'NavigationControl.ZoomOut': 'Oddialiť',
      'Popup.Close': 'Zavrieť',
    });
  });

  it('bez textov nechá predvolené (undefined)', () => {
    expect(localeFor({ center: [19, 48], zoom: 7 })).toBeUndefined();
  });

  it('každý text ovládania existuje v SK aj EN a líšia sa', () => {
    const sk = mapTexts('sk');
    const en = mapTexts('en');
    for (const k of Object.keys(sk.ui) as (keyof typeof sk.ui)[]) {
      expect(sk.ui[k], k).toBeTruthy();
      expect(en.ui[k], k).toBeTruthy();
    }
    expect(sk.ready).not.toBe(en.ready);
  });
});

// ---------------------------------------------------------------- kontrast fokusu (WCAG 1.4.11, ≥ 3:1)
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe('farba fokusu má voči pozadiu kontrast aspoň 3:1 vo svetlej aj tmavej téme', () => {
  const css = fs.readFileSync(path.join(__dirname, '../app/globals.css'), 'utf8');
  const blocks = {
    svetlá: css.slice(css.indexOf(':root{'), css.indexOf('}', css.indexOf(':root{'))),
    'tmavá (systém)': css.slice(css.indexOf('@media (prefers-color-scheme:dark)'), css.indexOf('}}', css.indexOf('@media (prefers-color-scheme:dark)'))),
    'tmavá (ručne)': css.slice(css.indexOf(':root[data-theme="dark"]{'), css.indexOf('}', css.indexOf(':root[data-theme="dark"]{'))),
  };
  for (const [name, block] of Object.entries(blocks)) {
    it(name, () => {
      const focus = block.match(/--color-focus:(#[0-9a-f]{6})/i)?.[1];
      const bg = block.match(/--color-bg:(#[0-9a-f]{6})/i)?.[1];
      expect(focus, `--color-focus v bloku ${name}`).toBeDefined();
      expect(bg, `--color-bg v bloku ${name}`).toBeDefined();
      expect(contrast(focus!, bg!)).toBeGreaterThanOrEqual(3);
    });
  }

  it('kontrola vie zlyhať: pôvodná žltá na svetlom pozadí neprejde', () => {
    expect(contrast('#ffb300', '#eef2ee')).toBeLessThan(3);
  });
});

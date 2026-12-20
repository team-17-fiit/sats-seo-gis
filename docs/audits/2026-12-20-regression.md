# Regresný beh po zlúčení opráv (T5-10) – 20. 12. 2026

**Čo:** prechod hlavných stránok a funkcií po zlúčení opráv šprintov 4 a 5 (#63 – #88), SK aj EN,
desktop aj mobil. Výsledok je OK / chyba pre každú položku a nové chyby sú zapísané nižšie ako
kandidáti do Plane.

**Verzia:** `main` @ `87d5ee5` (#88, dataset v0), nasadená na https://team-17-fiit.github.io/sats-seo-gis/
(workflow Deploy 20. 12. 2026 13:38 UTC, úspešný). Lokálne testy bežali nad `78b3490`; zmena `87d5ee5`
v `app/` nič nemení (len dáta a backend), CI na `main` pre `87d5ee5` je zelené.

## Ako sa testovalo

| Vrstva | Kde | Zariadenia | Nástroj |
|---|---|---|---|
| A. Regresný beh na produkcii | nasadený web (skutočná podcesta, vlastná podkladová mapa, dlaždice, SW, CDN) | desktop Chrome, mobil Pixel 7 | Playwright, `app/tests-regression/production.spec.js` (R1–R8) |
| B. Celé E2E nad buildom `main` | lokálny build `out/` | desktop Chrome, mobil Pixel 7 | Playwright, `app/tests/` (smoke, mapa, trasy, miesta, itinerár, moje miesta, offline, a11y, budgety…) |
| C. Smoke vlastnej mapy na produkcii | nasadený web | desktop | `app/tests-deployed/basemap.spec.js` (T5-11, PR #89) |
| D. SEO a štruktúrované dáta | build `out/` | – | `npm run test:seo` |
| E. Unit testy | – | – | Vitest (app), pytest (backend, bez DB) |

Opakovanie: `SITE_URL=… npx playwright test -c playwright.regression.config.js` (v `app/`).
V CI sa nespúšťa – je to ručný regresný beh, nie brána.

**Demo scenár:** samostatný dokument v repozitári zatiaľ nie je. Scenár R1–R8 pokrýva cestu návštevníka
z ukážky prototypu: úvod a mapa → trasa → plánovač výletu → miesto s príbehom → moje miesta → offline.

## Výsledky

### A. Produkcia – scenár R1–R8

| # | Scenár | Funkcie (PR) | Desktop SK | Desktop EN | Mobil SK | Mobil EN |
|---|---|---|---|---|---|---|
| R1 | **všetkých 108 stránok zo sitemap**: HTTP 200, práve 1 H1, žiadna chyba v konzole, žiadna neúspešná požiadavka, žiadna požiadavka mimo domény, žiadne vodorovné pretečenie | všetky | OK | OK | OK | OK |
| R2 | úvod: interaktívna mapa (MapLibre, vlastná podkladová mapa), vypnutie a zapnutie vrstvy „Vrcholy“ (voľba v adrese), prepínač jazyka | #68, #69, #83 | OK | OK | OK | OK |
| R3 | zoznam trás (7) → detail trasy → mapa trasy → „Naplánovať výlet z tejto trasy“ → plánovač so zastávkami | #66, #71, #87 | OK | OK | OK | OK |
| R4 | plánovač: posun zastávky, **otočenie smeru**, profil **Na bicykli**, pridanie miesta, adresa po obnovení stránky zachová itinerár aj profil | #71, #84, #85 | OK | – | OK ¹ | – |
| R5 | miesto (Devín): záložky Informácie / Príbeh (`radiogroup`), „V okolí“ s odkazmi (statické, bez API), mapa okolia | #70, #75, #76, #82 | OK | OK | OK | OK |
| R6 | moje miesta: pridanie kliknutím do mapy (bublina), uloženie, ostane po obnovení | #79, #80 | OK | – | OK ² | – |
| R7 | neexistujúca adresa → 404 so stránkou webu a odkazom na úvod | – | OK | – | OK | – |
| R8 | offline: navštívená stránka sa otvorí bez siete, nenavštívená ukáže offline stránku | #78, #81 | OK | – | OK | – |

¹ Na mobile sa po „Otočiť smer“ posunie obsah – nález **N1**. Funkcia samotná je v poriadku.
² Na mobile formulár pod mapou + **odkaz s miestami (`?m=`) otvorený v čistom prehliadači** (R6m) – E2E
to na mobile neoveruje (`my-places-share.spec.js` je len desktop), preto doplnené tu.

EN verzie R4, R6–R8 overuje E2E (B): `itinerary.spec.js` („Reverse direction“), `my-places*.spec.js`
(„anglická stránka“), `offline.spec.js` (SK aj EN).

### B. – E. Automatické testy

| Kontrola | Výsledok | Poznámka |
|---|---|---|
| E2E desktop + mobil (406 testov) | **OK** – 397 prešlo, 0 zlyhalo, 9 preskočených | preskočené sú zámerne len pre desktop (bublina, pridávanie myšou) – pozri R6m |
| Smoke vlastnej mapy na produkcii (T5-11) | **OK** – 4/4 | štýl, písma, ikony, `basemap.pmtiles`, `sats.pmtiles`, 0 cudzích domén |
| SEO + JSON-LD (108 stránok) | **OK** – 0 chýb, 11 varovaní | varovania: anglické stránky 11 miest majú príbeh len po slovensky – rieši otvorený PR #77 (T4-11) |
| Vitest (app) | **OK** – 344/344 testov | súbor `build-sw.test.mjs` sa na Windows nespustí – nález **N2** (v CI na Linuxe prechádza) |
| pytest (backend, bez DB) | **OK** – 98 prešlo, 41 preskočených (DB testy) | DB testy bežia v CI jobe data-contract – zelený |
| CI na `main` (`87d5ee5`) | **OK** | vrátane Lighthouse a k6 smoke |

## Nové chyby (do Plane)

| # | Chyba | Kde | Závažnosť | Návrh opravy |
|---|---|---|---|---|
| **N1** | Na mobile sa po ťuknutí na „Otočiť smer“ (a iných akciách plánovača) **posunie obsah o 24 px**: ohlásenie v `.itinerary-status` sa zalomí na dva riadky (24 → 48 px) a posunie voľbu profilu aj zoznam zastávok. Rýchle ďalšie ťuknutie trafí iný prvok (v regresnom teste ~1 z 7 pokusov ťuklo vedľa „Na bicykli“). Na desktope sa ohlásenie zmestí do riadka. | `/itinerar/`, mobil (412 px) | nízka (UX, posun rozloženia po akcii) | ohlásenie dať pod zoznam alebo `.itinerary-status` vyhradiť výšku dvoch riadkov na úzkom displeji (`min-height`) |
| **N2** | `app/scripts/build-sw.test.mjs` (54 testov service workera) **sa na Windows nespustí** – `SyntaxError: Invalid or unexpected token`. Príčina: `build-sw.mjs` začína shebangom `#!/usr/bin/env node` a Git na Windows (`core.autocrlf`) ho prevedie na CRLF, čo Vite nespracuje. S LF prejde 54/54. V CI (Linux) je všetko v poriadku, takže to nikto nevidí – vývojár na Windows však lokálne nemá testy SW. | vývojové prostredie (Windows) | nízka (len lokálne testy) | `.gitattributes`: `*.mjs text eol=lf` (alebo aspoň `app/scripts/*.mjs`) |

Pozorovania, ktoré nie sú chybou tohto behu:
- Filtre miest na úvode (T4-17) potrebujú API – nasadený web ho nemá, preto sa tam nezobrazujú (zámer).
  Overené E2E nad buildom s API v predošlom behu (T4-14) a unit testami.
- Chýbajúce anglické preklady príbehov (11 miest) – obsah, rieši PR #77.
- Ručný odposluch NVDA (protokol v `2026-12-06-a11y-manual.md`) nie je súčasťou tohto behu.

## Záver

Regresia po zlúčení opráv **neodhalila žiadnu chybu, ktorá by blokovala používanie**: všetky stránky
(108 × desktop aj mobil) a hlavné funkcie fungujú v SK aj EN, bez chýb v konzole a bez požiadaviek mimo
našej domény. Dve nové chyby nízkej závažnosti (N1, N2) sú zapísané vyššie na založenie v Plane.

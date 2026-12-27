# Metodika testovania (Príloha E, draft v0.2)

**Účel:** každá story je pokrytá testami; kvalita sa meria, nie tvrdí.
**Roly a nástroje:** test manažér; Vitest, pytest, Playwright, axe-core, Lighthouse CI, vlastná SEO kontrola, k6.

## Úrovne testov

| Úroveň | Nástroj | Čo dokazuje | Brána v CI | Kde |
|---|---|---|---|---|
| Unit (frontend) | Vitest | logika knižníc, adaptéry (MapAdapter) | 100 % pass | `app/src/**/*.test.ts` |
| Unit (backend) | pytest | API, repozitáre, ETL transformácie | 100 % pass | `backend/tests/` |
| Kontrakt dát | SQL + pytest | schéma, platná geometria, licencie | žiadna neznáma licencia | `data/db/checks.sql` |
| Geodáta (T2-11) | SQL + Python | nadväznosť úsekov (≤ 50 m), zastávky pri trase (≤ 200 m), poradie zastávok, súradnice v SR / prehodené lat-lon; varovania: duplicity, nadmorská výška, dĺžka trasy | 0 chýb (`check`), varovania (`warn`) len vypíše | `data/db/checks.sql`, `backend/pipelines/geocheck.py` (export pre web, aj v `export_static`) |
| **Graf ciest pre web (T5-21)** | pytest + `geocheck` | zlúčenie bodov bez odbočky a zachovanie tvaru cesty, profil (okresky bez diaľnice), najlacnejšia cesta v grafe = cesta pipeline (čas, dĺžka), rovnaký súbor pri inom poradí vstupu; súbory v repozitári: každý profil má graf, uzly v SR, platné úseky, žiadne odtrhnuté kúsky siete, graf siaha k zastávkam trás, veľkosť ≤ 5 MB; nad vzorkou DB graf každého profilu | 0 chýb | `backend/tests/test_export_graph.py`, `backend/pipelines/geocheck.py` (`check_graph`) |
| **SEO (T3-21, T3-22)** | vlastný audit nad `out/` (parse5) | každá stránka: unikátny title a description, práve 1 H1, poradie nadpisov, canonical, hreflang (vzájomný), alt texty, Open Graph, funkčné odkazy, sitemap = web, robots.txt | 0 chýb (`error`) | `app/scripts/seo/`, pravidlá v [seo-checks.md](seo-checks.md) |
| **Štruktúrované dáta (T3-04, T4-12, K19)** | ten istý audit + slovník schema.org | JSON-LD platný voči schema.org, BreadcrumbList podľa pravidiel Google, url = canonical, názov = H1, geo v SR; príbehová karta v JSON-LD = viditeľná karta (text, jazyk, licencia, zdroje) | 0 chýb na 100 % stránok | `app/scripts/seo/jsonld.mjs`, `app/tests/story-seo.spec.js` |
| E2E | Playwright | používateľské scenáre mobil + desktop | 100 % (K7) | `app/tests/` |
| **Zdieľanie (T4-19)** | Vitest + Playwright | výber spôsobu (telefón: systémové zdieľanie, počítač: schránka, inak ručné skopírovanie), zdieľa sa kanonická adresa, SK aj EN, ovládanie klávesnicou, ohlásenie výsledku (`role=status`) | 100 % pass | `app/src/lib/share.test.ts`, `app/tests/share.spec.js` |
| **Itinerár v odkaze (T4-18, UC-4)** | Vitest + Playwright | itinerár = slugy miest v `?i=a,b,c` (poradie, bez duplicít, ≤ 25, neznáme sa vynechajú a ohlásia, ostatné parametre ostanú), každá zmena hneď v adrese (`replaceState`), odkaz v novom okne = rovnaký itinerár, SK aj EN, ovládanie klávesnicou (fokus po posune/odobratí, `aria-disabled` na okraji), ohlasovanie (`role=status`), Zdieľať pošle adresu s itinerárom, odkaz zo stránky trasy, axe nad vyplneným itinerárom | 100 % pass | `app/src/lib/itinerary.test.ts`, `app/tests/itinerary.spec.js` |
| **Otočenie smeru trasy (T5-24, S5-8)** | Vitest + Playwright | `reverseStops` obráti poradie bez zmeny vstupu, dvojité otočenie = pôvodné, dĺžka z nového poradia, adresa `?i=` v novom poradí; tlačidlo len pri 2+ zastávkach, klávesnica, ohlásenie začiatku a konca, fokus ostane na tlačidle, krajné tlačidlá Vyššie/Nižšie po otočení, poradie po obnovení stránky, SK aj EN; axe nad vyplneným itinerárom | 100 % pass | `app/src/lib/itinerary.test.ts`, `app/tests/itinerary.spec.js` |
| **Trasa v prehliadači (T5-22, S5-8)** | Vitest | malé grafy: po sieti, napojenie na najbližší bod úseku (aj stred zlúčeného úseku), polomery napojenia postupne, priamka bez cesty, obíde odtrhnutý kúsok siete, lacnejšia (nie kratšia) cesta, čas bez penalizácie, obe smery rovnako dlhé, viac zastávok; **A* = Dijkstra** na 50 náhodných dvojiciach (kontrola kontroly: prehnaný odhad test zhodí); čítanie súboru grafu ako `export_graph.decode`; **skutočné grafy**: trasa cez zastávky všetkých 7 trás × 4 profily ≈ varianty z pipeline (−20 % až +15 %, ≥ 90 % po sieti) | 100 % pass | `app/src/lib/routing.test.ts`, `app/src/lib/routing.data.test.ts` |
| **Zdieľanie upravenej trasy (T5-25, S5-8)** | Vitest + Playwright | vlastný bod `@šírka:dĺžka:názov` tam a späť (čiarka, dvojbodka, %, & v názve), zakódované `@` a `:` od iných aplikácií, chybné body, duplicity a neznáme miesta vynechá, profil `p=bike` (pešo je predvolené a do adresy sa nepíše, prázdny itinerár profil neukladá), starý odkaz len so slugmi, otočenie s bodmi; odkaz s bodmi a profilom sa obnoví, zmena profilu a poradia je hneď v adrese, Zdieľať → iný prehliadač ukáže rovnakú trasu, pridanie Môjho miesta ako bodu, axe | 100 % pass | `app/src/lib/itinerary.test.ts`, `app/tests/itinerary.spec.js` |
| **Moje miesta na mape (T5-15, S5-6)** | Vitest + Playwright | pridanie (súradnice na 5 desatinných miest, prázdny názov = „Moje miesto N“, ≤ 25 miest, neplatné súradnice odmietne), premenovanie, zmazanie; `MapAdapter.setLayerData`, `getView`, `openPopup`; pridávanie len po zapnutí režimu (klik do mapy inak nič nepridá), klik na vlastný bod otvorí premenovanie, klávesnica (Pridať sem = stred mapy, Escape zruší, fokus po uložení a zmazaní), formulár v bubline na širokej obrazovke a pod mapou na úzkej a v statickom náhľade, SK aj EN, axe nad bublinou a zoznamom vo svetlej aj tmavej téme | 100 % pass | `app/src/lib/myPlaces.test.ts`, `app/src/lib/map/map.test.ts`, `app/tests/my-places.spec.js` |
| **Uloženie a zdieľanie vlastných miest (T5-16, S5-6)** | Vitest + Playwright | uloženie a načítanie z `localStorage`, poškodený alebo cudzí záznam, zakázané úložisko, odkaz `?m=šírka,dĺžka,názov` tam a späť (diakritika, čiarka, `&` v názve), chybné položky a limit 25, spojenie s uloženými miestami bez duplicít, výrez mapy; miesta po obnovení stránky, odkaz načíta mapu a vyčistí adresu, Zdieľať skopíruje odkaz, ktorý miesta prenesie do iného prehliadača, SK aj EN, axe nad zoznamom | 100 % pass | `app/src/lib/myPlaces.test.ts`, `app/tests/my-places-share.spec.js` |
| **Prístupnosť (T3-15, K17)** | axe-core v Playwright + vlastné testy | WCAG 2.2 AA na každej stránke zo sitemap, tmavá téma, mobil, načítaná mapa; klávesnica, viditeľný fokus, reflow 320 px, text 200 %, reduced motion | 0 porušení WCAG A/AA, 0 serious/critical best-practice | `app/tests/a11y.spec.js` |
| **Prístupnosť – ručná kontrola (T4-14, S4-5)** | klávesnica + strom prístupnosti v Chrome, protokol pre NVDA; nálezy pokryté testami | fokus po načítaní mapy (canvas / náhľad, pri chybe späť na tlačidlo) a ohlásenie stavu, texty MapLibre v jazyku stránky, kontrast indikátora fokusu ≥ 3 : 1 v každej téme (z `globals.css`), stavový riadok filtrov, „V okolí“ v jazyku stránky | 100 % pass | `app/src/lib/a11y.test.ts`, `app/tests/a11y.spec.js`, [audit 2026-12-06](../audits/2026-12-06-a11y-manual.md) |
| **Regresný beh (T5-10)** | Playwright proti nasadenému webu (`playwright.regression.config.js`), desktop + mobil | všetky stránky zo sitemap (200, 1 H1, bez chýb v konzole, bez cudzích domén, bez pretečenia) a hlavné toky: mapa a vrstvy, trasa → plánovač, otočenie a profil, miesto s príbehom a „V okolí“, moje miesta (aj odkaz na mobile), 404, offline | ručne po zlúčení opráv (nie brána CI); report v `docs/audits/` | `app/tests-regression/production.spec.js`, [report 2026-12-20](../audits/2026-12-20-regression.md) |
| **Výkon (T3-14, K1–K4)** | Lighthouse CI (desktop + mobil), Playwright | skóre ≥ 80, LCP, CLS, TBT, FCP, veľkosť JS/HTML/celku, počet požiadaviek, 0 cudzích domén, CLS a JS po načítaní mapy | budgety v [performance-budgets.md](performance-budgets.md) | `app/lighthouse/`, `app/tests/budgets.spec.js` |
| **Offline / service worker (T4-06, T4-07, K11)** | Vitest (napodobený SW) + Playwright (skutočný SW, `setOffline`) | registrácia a navigation preload, offline stránka bez siete (SK aj EN, bez chýb v konzole), návrat po obnovení pripojenia, 404 ostane 404, navštívené stránky a geometrie `/geo/*.json` bez siete (aj vstupná stránka, kde sa SW zaregistroval), stropy cache, kúsky `.pmtiles` (Range/206) zo siete a bez siete z cache, nový ETag zmaže staré kúsky (T4-08), písma a ikony mapy `/map/` cache-first so stropom (T4-02), cache-first `_next/static`, mazanie starých cache | 100 % pass | `app/scripts/build-sw.test.mjs`, `app/tests/offline.spec.js` |
| **Záťaž API (T4-13, S4-5)** | k6 (Docker `grafana/k6`) | mix endpointov ako z webu (okolie, filtre, vyhľadávanie, detaily, 404/422); p95 < 300 ms celkovo aj pre každý endpoint, chybovosť < 1 %, checks > 99 %, žiadne vypadnuté požiadavky; kontrola kontroly (`P95_MS=1` musí zlyhať) | smoke v každom PR (`api-load`, režim file); load nad PostGIS + Docker image každú noc (`load-test.yml`) | `backend/load/api.js`, [k6-testing.md](../k6-testing.md) |
| **Smoke test nasadeného webu (T5-11)** | Playwright proti produkčnej adrese (`playwright.deployed.config.js`) | úvodná stránka a stránka miesta (SK, EN): mapa MapLibre z vlastného štýlu `/map/style-{sk,en}.json`, písma, ikony, `basemap.pmtiles` a `sats.pmtiles`; **žiadna požiadavka mimo našej domény** (záložná OpenFreeMap = chyba), žiadna neúspešná požiadavka, žiadna chyba v konzole; kontrola kontroly (bez štýlu musí test vidieť OpenFreeMap) | po každom nasadení, job `smoke` vo workflow Deploy | `app/tests-deployed/basemap.spec.js` |

## Spustenie lokálne (v `app/`)

```bash
npm run build          # statický web do out/
npm run test:unit      # Vitest (vrátane testov SEO auditu)
npm run test:seo       # SEO + JSON-LD kontrola všetkých stránok
npm run test:e2e       # Playwright (vrátane a11y a budgetov); npm run test:a11y / test:budgets samostatne
npm run lhci           # Lighthouse CI desktop; npm run lhci:mobile = mobil
npm run test:deployed  # smoke test nasadeného webu (SITE_URL=…, predvolene produkcia)
```

Záťaž API (v koreni repa, stačí Docker): `make load-smoke` proti bežiacemu API, alebo celé nad PostGIS
`docker compose up -d --build db api && docker compose run --rm etl && docker compose run --rm k6 run -e PROFILE=load backend/load/api.js`
([k6-testing.md](../k6-testing.md)).

`npm run preview` spúšťa `scripts/preview.mjs` – server, ktorý sa správa ako GitHub Pages
(gzip, `/cesta` → `/cesta/`, 404 so stavom 404). Pozor: na niektorých firemných počítačoch
bezpečnostný softvér dekomprimuje lokálnu prevádzku prehliadača, takže Lighthouse lokálne hlási
väčšie veľkosti a horšie mobilné metriky než v CI. Smerodajný je beh v CI
(podrobnosti v [performance-budgets.md](performance-budgets.md#lokálne-meranie)).

## Pravidlá

1. Unit test pre každú službu; názov testu opisuje správanie.
2. Jeden E2E scenár na user story; mobilný aj desktop profil.
3. Budgety: LCP 2,5 s, CLS 0,1, TBT 200 ms, Lighthouse ≥ 80, JS ≤ 125 kB gzip – čísla sú len v `app/lighthouse/budgets.cjs`.
   Zvýšiť budget smie len vedomé rozhodnutie zdôvodnené v PR, nie „aby CI prešlo“.
4. Červená brána blokuje merge; nestabilný test sa opraví v rámci šprintu.
5. Unit testy nesmú potrebovať sieť ani databázu (repozitáre sa podvrhnú – `FilePoiRepository`, `FakeMapAdapter`).
6. **Kontrola musí vedieť zlyhať.** Každé SEO pravidlo má unit test, ktorý mu podstrčí chybnú stránku
   (`scripts/seo/audit.test.mjs`); a11y sada má „kontrolu kontroly“, ktorá do stránky vloží známe chyby
   a overí, že ich axe a test fokusu nájdu. Test, ktorý nikdy nespadne, nič nedokazuje.
7. Kontroluje sa celý web, nie vzorka: SEO audit a axe prechádzajú všetky stránky zo sitemap.

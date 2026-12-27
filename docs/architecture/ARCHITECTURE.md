# Architektúra SATS-SEO-GIS

Stručne: **dáta → databáza → API a web.** Nič viac zatiaľ netreba.

```mermaid
flowchart LR
  ZDROJE["Zdroje dát<br/>OSM, GeoNames, rurAllure,<br/>naše trasy (paths.json)"]
  DB[("Databáza<br/>PostgreSQL + PostGIS")]
  API["API<br/>FastAPI · backend/"]
  WEB["Web<br/>Next.js · app/"]

  ZDROJE -- "import (backend/pipelines)" --> DB
  DB --> API
  API -- "doplnkové dáta" --> WEB
  DB -- "export pri builde" --> WEB
```

## Tri časti

| Časť | Priečinok | Čo robí | Technológia |
|---|---|---|---|
| **Web** | `app/` | stránky trás a vrcholov, mapa | React, Next.js, MapLibre |
| **API** | `backend/app/` | vracia trasy a miesta ako JSON (`/api/v1/...`) | Python, FastAPI |
| **Dáta** | `backend/pipelines/`, `data/` | stiahne a vyčistí dáta, uloží ich do DB | Python, PostgreSQL + PostGIS |

**Prečo web nečaká na API:** stránky sa vygenerujú vopred (pri `npm run build`) ako hotové HTML.
Vyhľadávač ich tak vidí celé a načítajú sa rýchlo – to je hlavná požiadavka zadania (SEO).
API pridáva len doplnky, napr. vyhľadávanie miest (T4-16):
`/api/v1/pois?q=cerveny&category=castle&region=SK-BL` (názov aj bez diakritiky, kategória, kraj) a zoznamy pre
filtre `/api/v1/regions` (kraje) a `/api/v1/categories` (kategórie s počtom miest). Kraj miesta sa určí z hraníc
krajov Natural Earth; miesto tesne za zjednodušenou hranicou (do 2 km) dostane najbližší kraj, miesta v zahraničí
kraj nemajú. Názvy krajov a kategórií SK/EN sú v `data/seed/regions.json` a `data/seed/categories.json`.

**Miesta v okolí bez servera (T5-19):** blok „V okolí“ na stránke miesta a trasy sa vypočíta pri `npm run build`
zo snapshotu dlaždíc `data/snapshot/tiles/pois.geojsonl.gz` (všetky schválené miesta, OSM ODbL + naše zastávky),
takže je priamo v HTML – funguje na GitHub Pages bez API, offline aj pre vyhľadávače. Do 5 km sa vyberie 8 miest,
najprv dôležitejšie (tier 1, 2), potom bližšie; zoznam je zoradený podľa vzdialenosti, bez názvov bez písmen
(„01“) a opakovaní. Pod zoznamom je zdroj © OpenStreetMap contributors (ODbL). Logika: `app/src/lib/nearbyStatic.ts`.
Predtým sa blok sťahoval z `/api/v1/pois?near=`, API však na webe nie je nasadené, takže sa nezobrazoval.

**Itinerár bez servera (T4-18):** plánovač výletu (`/itinerar/`, `/en/itinerary/`) ukladá itinerár len do adresy
(`?i=devin,bojnicky-zamok` – slugy miest v poradí), nie do databázy ani cookies. Stránka je statická, adresu číta
prehliadač a každú zmenu do nej hneď zapíše; odkaz je teda zároveň uložený aj zdieľaný itinerár. Logika:
`app/src/lib/itinerary.ts`. Canonical aj sitemap majú len čistú adresu bez itinerára.
Tlačidlo „Otočiť smer“ (T5-24, S5-8) obráti poradie zastávok (`reverseStops`). Čísla zastávok, dĺžka a adresa sa
odvodzujú z poradia, takže sa prepočítajú samy; to isté platí pre trasu po cestách a čas, keď ich S5-8 doplní.
Zdieľanie upravenej trasy (T5-25, S5-8) rozširuje ten istý formát: zastávka v `?i=` je slug miesta alebo vlastný
bod `@šírka:dĺžka[:názov]` (súradnice na 5 desatinných miest, názov cez `encodeURIComponent`, napr.
`?i=devin,@48.14382:17.10674:Chata%2C%20pod%20lesom,bojnicky-zamok&p=bike`) a `p=bike` je profil (pešo je predvolené
a do adresy sa nepíše). Staré odkazy len so slugmi fungujú ďalej. Vlastné body sa do itinerára pridajú z uložených Mojich miest
(T5-16) alebo prídu v odkaze.

**Moje miesta na mape (T5-15, S5-6):** na každej mape (úvod, trasa, miesto) si návštevník po kliknutí na
„Pridať miesto“ pridá vlastný bod kliknutím do mapy alebo tlačidlom „Pridať sem“ (stred mapy, pre klávesnicu),
premenuje ho a zmaže. Formulár je na širokej obrazovke bublina na mape, na úzkej a v statickom náhľade panel pod
mapou. Komponent `MyPlaces` sa načíta až po mape a pracuje len cez `MapAdapter` – na to pribudli `setLayerData`
(prekreslenie bodov), `getView` (stred a zoom) a `openPopup` (bublina s vlastným obsahom; statický náhľad vráti
`null`). Logika: `app/src/lib/myPlaces.ts`.

**Uloženie a zdieľanie vlastných miest (T5-16, S5-6):** miesta sa ukladajú do `localStorage` (kľúč
`sats-seo-gis:my-places`, JSON `{v: 1, places: [{name, lon, lat}]}`), spoločne pre všetky mapy webu. Každý prístup
k úložisku je v `try/catch`; keď ho prehliadač nepovolí, miesta fungujú do obnovenia stránky a poznámka pod
zoznamom ponúkne Zdieľať. Pri uložených miestach ukáže mapa ešte pred načítaním počet miest a po načítaní ich
zobrazí; mapa sa kvôli nim sama nenačíta (úvodný JS a LCP ostávajú rovnaké). Tlačidlo Zdieľať pošle odkaz na
aktuálnu stránku s parametrom `m` pre každé miesto: `?m=šírka,dĺžka,názov` (názov cez `encodeURIComponent`).
Takýto odkaz načíta mapu, pridá miesta k uloženým (rovnaké vynechá, nad 25 nepridá a ohlási), nastaví výrez na
ne a parameter z adresy odstráni (`history.replaceState`); canonical ostáva bez parametra.

**Mapa plánovača a zastávky pinom (T5-23, S5-8):** plánovač výletu má mapu (načíta sa po kliknutí ako ostatné).
Klik do mapy vytvorí pin, pod mapou sa vyberie názov a „za ktorú zastávku“ ho zaradiť (`insertStop` v
`lib/itinerary.ts`; v odkaze ako `@lat:lon:názov`, T5-16). Zastávky sa ďalej presúvajú a odoberajú v zozname. Po
každej zmene zastávok alebo profilu sa trasa prepočíta po cestách v prehliadači (`loadGraph` + `routeStops`
z `lib/routing.ts`, graf profilu z T5-21) a nakreslí cez `MapAdapter.setLayerData`; pod zastávkami je dĺžka a čas.
Bez siete ostane priamka s upozornením. `MapLoader` na to dostal `onReady(map)`.

**Profil trasy (T5-14, S5-5):** pod mapou trasy je voľba pešo / na bicykli / autom po diaľnici / autom po
okreskách s dĺžkou a časom zvoleného profilu (varianty z T5-13 v `paths.json`; texty sa vyrobia pri builde).
Čiara každého profilu je samostatný statický súbor `/geo/trasy/<slug>.<profil>.json` (pešo bez prípony, ako
doteraz) – mapa stiahne len zvolený a pri prepnutí vymení dáta vrstvy `path-line` cez `MapAdapter.setLayerData`
(MapLibre aj statický náhľad). Voľba je v odkaze `?p=bike` (rovnaký parameter ako plánovač; pešo = bez
parametra). Logika: `app/src/lib/trailProfile.ts`.

**Zapínanie a vypínanie vrstiev (T5-17, T5-18, S5-7):** pod mapou sú checkboxy – na úvodnej mape vrcholy a skupiny
miest („Zobraziť na mape“), na stránke trasy a miesta skupiny miest v okolí („Miesta v okolí“). Miesta z dlaždíc sa
kreslia ako samostatná vrstva pre každú skupinu (`sats-pois-heritage`, `-towns`, `-nature`, `-other`; filter
`poiGroupFilter` v `lib/map/style.ts`, nezaradená kategória padne do „ostatné“), `MapAdapter.setLayerVisible(id,
visible)` ich vypína cez `visibility` v MapLibre, v statickom náhľade skryje skupinu bodov SVG. Voľba sa pamätá
v prehliadači a dá sa poslať v odkaze (`?skryt=peaks,sats-pois-nature`; odkaz má prednosť). Logika:
`app/src/lib/layerToggle.ts`. Body samotnej stránky (zastávky trasy, bod miesta) sa nevypínajú.

**Trasa počítaná v prehliadači (T5-22):** `app/src/lib/routing.ts` stiahne graf ciest zvoleného profilu
z nášho webu (`/data/graph/<profil>.json`, T5-21), zastávky napojí na najbližší bod úseku a spojí ich v poradí
algoritmom A* (Dijkstra s odhadom vzdialenosť / najvyššia rýchlosť profilu). Pravidlá napojenia a parametre
profilov sú tie isté ako v `backend/pipelines/network.py`, takže trasa na webe zodpovedá variantom trás
z pipeline (test nad skutočnými grafmi: pešo −2 až +7 %, autom do −2,2 %, okrem známych medzier grafu). Vráti čiaru, dĺžku a čas po častiach aj spolu;
keď cesta v grafe nie je, ostane priamka. Príprava grafu trvá 0,1–0,2 s a aj trasa cez celé Slovensko
do 0,13 s (Node, desktop), preto beží v hlavnom vlákne. Modul nemá DOM ani fetch v logike, takže sa dá
presunúť do web workera, ak by to na slabších mobiloch bolo treba.

**Prečo to beží aj bez databázy:** API vie čítať dáta zo súboru `data/seed/paths.json`
(`REPOSITORY=file`). Na bežný vývoj teda databázu nepotrebuješ.

## Databáza – najdôležitejšie tabuľky

| Tabuľka | Čo obsahuje |
|---|---|
| `path` | 7 tematických trás (názov, farba, obťažnosť) |
| `poi` | miesta – hrady, vrcholy, kostoly… (poloha, kategória) |
| `poi_path` | ktoré miesto je na ktorej trase a v akom poradí |
| `source`, `licence` | odkiaľ dáta sú a pod akou licenciou – **každé miesto ich musí mať** |
| `route`, `route_segment` | trasa z OSM (napr. EuroVelo) > podtrasa (`parent_id`) > úseky s geometriou |
| `path_variant` | úsek našej trasy pre každý profil (pešo, bicykel, auto po diaľnici, auto po okreskách): čiara, dĺžka, čas |

Ostatné tabuľky (hranice krajov, GeoNames) sú pomocné. Celá schéma: `data/db/migrations/`.

## Ako sa dáta dostanú do databázy

1. **Načítanie** – skripty v `backend/pipelines/` (`load_osm`, `load_geonames`, `load_rurallure`, `load_sopsr`, `load_pusr`, `seed_paths`) uložia surové dáta.
2. **Kontrola** – `promote` zahodí duplicity a zlé riadky (bez mena, mimo Slovenska, bez licencie) do karantény;
   miesto s menom bez písmena („01“, „1885“) nechá ako kandidáta, takže sa nezverejní (T5-01),
   a úseky našich trás medzi zastávkami povedie po sieti ciest a chodníkov z OSM (`pipelines/network.py`).
   Každý úsek vyráta pre štyri **profily** – pešo, bicykel, auto po diaľnici, auto po okreskách – a uloží čiaru,
   dĺžku a čas do `canonical.path_variant`. Profil určuje povolené typy ciest (OSM `highway`), rýchlosť a
   penalizácie: auto po okreskách nesmie na diaľnicu ani rýchlostnú cestu, peší a cyklista tiež nie.
   Časy sú orientačné: rýchlosť podľa typu cesty, bez prevýšenia a bez jednosmeriek.
3. **Wikidata** – `load_wikidata` doplní miestam s Wikidata ID opis SK/EN, obrázok, web a príznak UNESCO;
   `load_commons` k obrázkom doplní autora a licenciu z Wikimedia Commons (`canonical.poi_image`).
4. **Overenie** – `validate` skontroluje, že je všetko v poriadku (kontrakty v `data/db/checks.sql`); export pre web
   kontroluje `geocheck` – geometriu a zdroj s licenciou každého miesta, fotky a príbehovej karty. Zmrazená verzia
   dát s počtami, kontrolnými súčtami a známymi nedostatkami je opísaná v
   [docs/planning/dataset-v0.md](../planning/dataset-v0.md) (tag `data-v0`). Potom `refresh_marts` obnoví `marts.mart_search`
   (verejné miesta s krajom a textom na vyhľadávanie bez diakritiky), z ktorého číta API.
5. **Export** – `export_static` zapíše trasy do `app/public/data/paths.json`, odkiaľ ich berie web.
   Každá trasa má v `variants` pre každý profil (`foot`, `bike`, `car_fast`, `car_backroads`) dĺžku, čas a čiary
   úsekov; `segments` ostáva čiarou profilu pešo, ktorú web kreslí dnes. V dlaždiciach je každý úsek vo vrstve
   `paths` raz za profil (atribúty `profile`, `length_km`, `duration_min`); mapa z nich kreslí jeden profil
   (`tilesPathsFilter`, predvolene pešo).
   `export_tiles` zapíše vrstvy `paths` a `pois` z `marts.mart_tiles` do `data/processed/tiles/*.geojsonl` –
   vstup pre tippecanoe (PMTiles z5–z15); len verejný obsah (všetky schválené miesta), každý prvok so svojou licenciou.
   `make export` (`export_tiles --snapshot`) z nich zapíše aj **snapshot** do `data/snapshot/tiles/` (v gite):
   vrstvy `.geojsonl.gz` a `manifest.json` s dátumom, SHA256, počtom prvkov a licenciami. Licencia mimo
   ODbL / CC BY / CC0 / PD export zastaví (licenčný register, pravidlá 1–2). Rovnaké dáta dajú rovnaké súbory.
   `export_graph` zapíše **graf ciest** pre prepočet trasy na webe (T5-21) do `app/public/data/graph/<profil>.json`,
   jeden súbor na profil (2,7–4,1 MB, po gzipe 0,8–1,3 MB). Web nad ním nájde najlacnejšiu cestu sám, bez
   routovacieho servera; rýchlosti a penalizácie sú tie isté ako v `network.py`.
   - **Pásmo:** cesty do 2 km od čiar našich trás pešo a na bicykli, do 15 km autom. Trasy vedú cez väčšinu
     Slovenska, takže 15 km pre všetky profily by bola takmer celá sieť krajiny (pešo 25 MB).
   - **Čo v grafe nie je:** vjazdy a parkoviská (`service`), chodníky popri ulici (`footway`), schody a pešie zóny,
     slepé odbočky kratšie ako 500 m a kúsky siete s menej ako 5 km ciest. Zastávku web napojí na najbližší úsek
     priamkou, tak ako pipeline. Graf môže mať viac častí, ktoré pásmo nespája – medzi nimi cesta nie je.
   - **Uzly a úseky:** body cesty, kde sa nedá odbočiť, sú zlúčené; z tvaru cesty ostali len body, bez ktorých by
     sa čiara odchýlila o viac ako 30 m. Úsek je teda rovná čiara medzi dvoma uzlami, jeho dĺžka a čas sú skutočné.
     Úseky sú obojsmerné (jednosmerky pipeline nerozlišuje).
   - **Tvar súboru** (celé čísla zapísané ako rozdiely, aby bol súbor malý):
     `nodes` = `[dx0, dy0, dx1, dy1, …]`, súradnice uzla sú súčet rozdielov po tento uzol a
     `lon = origin[0] + x / scale`, `lat = origin[1] + y / scale`;
     `edges` = `[da, db, m, s, p, …]`, kde `a` = predošlé `a` + `da`, `b = a + db`, `m` je dĺžka v metroch,
     `s` čas v sekundách a cena úseku pre hľadanie cesty je `s + p`. Čítanie je v `export_graph.decode`.
6. **Dlaždice** – `build_tiles` (`make tiles`) z nich cez tippecanoe vyrobí `data/processed/tiles/sats.pmtiles`
   s vrstvami `paths` a `pois`; atribúcia v dlaždiciach (© OpenStreetMap contributors pri ODbL prvkoch,
   SATS-SEO-GIS pri CC BY) sa zobrazí v pätičke mapy. tippecanoe nie je pre Windows, v Git Bash ho spusti cez WSL.
   Nasadenie (workflow Deploy) nemá DB: zo snapshotu po overení SHA256 (`export_tiles --from-snapshot`) vyrobí
   `app/public/tiles/sats.pmtiles` a vedľa neho zverejní `manifest.json` (kontrolný súčet dát nasadenia).
   To isté overuje CI job `tiles` pri každom PR (aj veľkosť archívu do 40 MB). Mapa na úvodnej stránke z dlaždíc
   kreslí trasy a miesta (T3-09). Lokálne súbor nie je a mapa kreslí len vrstvy z JSON.
7. **Podkladová mapa** (T4-01) – workflow **Basemap** (sám po merge a raz mesačne, alebo ručne v Actions › Basemap) vyreže z denného
   buildu Protomaps basemap (OSM + Natural Earth) Slovensko s ~10 km okolím (`data/basemap/slovakia-region.geojson`) do `basemap-sk.pmtiles` (`pmtiles extract`, cez HTTP
   Range – nesťahuje celú planétu) a nahrá ho do GitHub Release `basemap` (súbor má desiatky MB, do gitu nepatrí).
   Po dobehnutí sa spustí Deploy, ktorý ho stiahne do `app/public/tiles/basemap.pmtiles` a nastaví `NEXT_PUBLIC_BASEMAP=1`; zoom sa vyberie sám (najväčší z z12–z15 v rozpočte). Rozpočet 300 MB
   (GitHub Pages má limit 1 GB na celý web).
8. **Štýl podkladovej mapy** (T4-02) – `npm run map-assets` (`scripts/fetch-map-assets.mjs`) stiahne písma (Noto Sans,
   OFL) a ikony z `protomaps/basemaps-assets` (pevný commit) a `scripts/build-map-style.mjs` vygeneruje štýl
   `style-{sk,en}.json` – vrstvy `@protomaps/basemaps` (svetlý štýl, názvy SK/EN, zvýraznené chodníky a cyklotrasy)
   nad `basemap.pmtiles`. Všetko ide do `app/public/map/` (v gite nie je, ~14 MB, Deploy to spraví sám). Štýl je JSON,
   nie JavaScript – knižnica štýlu sa do prehliadača neposiela (rozpočet MapLibre); `lib/map/basemapStyle.ts` len
   doplní adresu webu. Mapa tak nepotrebuje žiadny cudzí server a service worker ju
   vie ukázať aj offline (`sats-tiles-v1` + `sats-map-v1`, T4-08). Bez `NEXT_PUBLIC_BASEMAP` (lokálny vývoj)
   zostáva záložne OpenFreeMap.

## Spustenie s databázou (Git Bash, voliteľné)

Potrebuješ navyše [Docker Desktop](https://www.docker.com/products/docker-desktop/). Bez databázy stačí návod v [README](../../README.md).

```bash
docker compose up -d db                 # databáza na localhost:5432

cd backend
export DATABASE_URL=postgresql://satsgis:satsgis@localhost:5432/satsgis
python -m pipelines.migrate             # vytvorí tabuľky
python -m pipelines.seed_paths          # 7 trás a ich zastávky
python -m pipelines.load_rurallure --fixture
python -m pipelines.promote
python -m pipelines.validate            # všetky riadky musia mať ✓

REPOSITORY=postgis python -m uvicorn app.main:app --reload --port 8000
```

Import celého OSM (`load_osm`) potrebuje navyše program `osm2pgsql` – zatiaľ ho netreba, beží automaticky v CI.

## Čo je hotové a čo príde

| Teraz (šprint 1) | Neskôr |
|---|---|
| databáza, import dát na vzorkách, 7 trás | celé dáta OSM, Wikidata (šprint 2) |
| API: trasy, miesta, miesta v okolí | stránky jednotlivých miest, angličtina (šprint 2–3) |
| web: zoznam a detail trás, mapa po kliknutí | vlastné mapové dlaždice, offline režim (šprint 3–4) |
| CI: kontrola kódu a testy pri každom PR | kvízy, body, AI (letný semester) |

Rozhodnutia a ich dôvody sú v [docs/adr/](../adr/README.md).

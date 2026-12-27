# Licenčný register dát (US-11)

*Zodpovedá: člen C (dáta) · založené v šprinte 1-1Z · strojová verzia: `data/db/migrations/002_seed_licences.sql`, `008_protected_areas.sql`, `009_heritage_areas.sql`, `011_poi_image.sql`*

Pravidlo: **každý riadok** v kanonickej DB odkazuje na `source_id` a `licence_id`. Zdroj, ktorý tu nie je,
sa nesmie importovať (licenčná brána v `pipelines.promote` a v CI dátovom kontrakte).
Úplnosť registra stráži test `backend/tests/test_licence_register.py`: každý zdroj a licencia z dát webu
(`pois.json`, `paths.json`, snapshot dlaždíc) aj z DB musí mať riadok tu a zdroj aj v `data/SOURCES.md` (T5-01).

## Licencie

| `licence.code` | Názov | Povinnosti | Share-alike | Smie do PMTiles s OSM |
|---|---|---|---|---|
| `ODbL-1.0` | Open Database License 1.0 | atribúcia „© OpenStreetMap contributors“, odvodená DB pod ODbL | áno | áno |
| `CC-BY-4.0` | Creative Commons Attribution 4.0 | atribúcia, uviesť zmeny | nie | áno (atribúcia) |
| `CC-BY-SA-4.0` | Creative Commons Attribution-ShareAlike 4.0 | atribúcia (autor, licencia), uviesť zmeny | áno | áno (atribúcia) |
| `CC0-1.0` | Public Domain Dedication | žiadne (atribúcia vítaná) | nie | áno |
| `PD` | Public domain | žiadne | nie | áno |
| `PROPRIETARY` | Partnerské dáta (LOI) | podľa zmluvy, nezverejňovať | – | **nie** |

## Zdroje

| `source.code` | Zdroj | Licencia | Použitie | Tabuľky | Aktualizácia | Stav |
|---|---|---|---|---|---|---|
| `osm` | OpenStreetMap – Geofabrik extrakt SR | ODbL-1.0 | POI, trasy `route=*`, geometria | `staging.osm_poi`, `staging.osm_route` | týždenne | ✅ ingest skript |
| `naturalearth` | Natural Earth 1:10m admin 0/1 | PD | hranica SR, kraje (rozsah pre validáciu, kraj miesta pre vyhľadávanie v API – T4-16) | `admin_area`, `marts.mart_search` | pri zmene | ✅ ingest skript |
| `geonames` | GeoNames dump `SK` | CC-BY-4.0 | sídla, georeferencie, vyhľadávanie | `geonames_place` | štvrťročne | ✅ ingest skript |
| `rurallure_ds1` | rurAllure DS1 – POI pútnických trás | CC-BY-4.0 ✓ | doplnkové POI (pilot B) | `staging.rurallure_ds1` | pri zmene | ✅ import (fixture), licencia overená |
| `rurallure_ds6` | rurAllure DS6 – GPX/GeoJSON trasy | CC-BY-4.0 ✓ | geometria pútnických trás | `staging.rurallure_ds6` | pri zmene | ✅ import (fixture), licencia overená |
| `wikidata` | Wikidata SPARQL | CC0-1.0 | opis SK/EN, obrázok, web, UNESCO pre POI s Wikidata ID | `staging.wikidata_item` → `poi` | týždenne | ✅ `load_wikidata` (S2-3) |
| `wikimedia_commons` | Wikimedia Commons API (metadáta súborov) | CC-BY-SA-4.0; licencia každého obrázka (CC BY-SA, CC BY, CC0, PD …) uložená pri ňom | autor a licencia obrázkov POI na atribúciu | `poi_image` | s Wikidata | ✅ `load_commons` (T3-12) |
| `wikipedia_sk` | Slovenská Wikipédia (sk.wikipedia.org) – texty článkov | CC-BY-SA-4.0 (share-alike: prebraté texty zostávajú pod CC BY-SA 4.0) | príbehové karty miest – skrátené a upravené úvody článkov; pri každej karte autor, odkaz na článok a licencia | `data/seed/stories.json` → `pois.json` (`story`) | ručne pri zmene textu | ✅ T4-10 (11 zastávok Hlavnej osi) |
| `natura2000` | EEA Natura 2000 | CC-BY-4.0 | chránené územia | – | ročne | ⏳ backlog |
| `sopsr` | ŠOP SR – chránené územia VCHÚ a MCHÚ (WFS `chranene_objekty`) | CC-BY-4.0 | názov chráneného územia pri POI | `protected_area` | ročne | ✅ `load_sopsr` (T2-08) |
| `pusr` | Pamiatkový úrad SR – PAMIS WFS (pamiatkové rezervácie, zóny, UNESCO lokality) | CC-BY-4.0 | názov pamiatkového územia pri POI | `heritage_area` | ročne | ✅ `load_pusr` (T2-08) |
| `team_curated` | Kurátorské dáta tímu (`data/seed/paths.json`, `peaks.geojson`) | CC-BY-4.0 | 7 trás, zastávky, vrcholy | `path`, `poi`, `poi_path` | priebežne | ✅ seed |
| `openfreemap` | OpenFreeMap štýl „liberty“ (dlaždice z OSM) | ODbL-1.0 | záložná podkladová mapa pri lokálnom vývoji bez `basemap.pmtiles` | – (runtime) | – | ✅ len vývoj |
| `protomaps` | Protomaps basemap – denný build planéty, výrez SR + 10 km (`pmtiles extract --region`) | ODbL-1.0 (OSM) + PD (Natural Earth) | vlastná podkladová mapa (T4-01) | – (súbor `basemap.pmtiles`) | mesačne a po zmene workflow Basemap (automaticky) | ✅ výrez (T4-01), štýl (T4-02) |
| `basemaps_assets` | Písma Noto Sans (Regular, Medium, Italic) a ikony štýlu – `protomaps/basemaps-assets` (commit `028c18f7`, archív overený SHA256) | OFL-1.1 (písma, `fonts/OFL.txt`) + MIT (ikony odvodené z `tangrams/icons`, © 2017 Mapzen, `sprites/LICENSE.md`) | popisy a ikony podkladovej mapy (T4-02) | – (súbory `/map/`) | pri zmene commitu v `fetch-map-assets.mjs` | ✅ |

## Odvodené exporty

| Export | Obsah | Licencia | Atribúcia | Kde |
|---|---|---|---|---|
| `basemap.pmtiles` | podkladová mapa SR (cesty, budovy, voda, krajinná pokrývka, názvy) z Protomaps basemap | **ODbL-1.0** (OSM), Natural Earth PD | „© OpenStreetMap contributors“ · „Protomaps“ (`basemap.json` vedľa súboru) | GitHub Release `basemap` (nie v gite) → web `/tiles/` (T4-01) |
| `pois.json` | 38 zastávok našich trás: poloha a názvy (tím), opis, obrázok a UNESCO z Wikidata, autor a licencia obrázka z Commons, otváracie hodiny z OSM, chránené a pamiatkové územie (ŠOP SR, PÚSR), príbehové karty | miesto **CC-BY-4.0** (`team_curated`); opis CC0-1.0; obrázok podľa `image_licence` (CC BY-SA, CC BY, PD); otváracie hodiny ODbL-1.0; územia CC-BY-4.0; karta **CC-BY-SA-4.0** (`story.licence`) | pri údaji na stránke miesta (zdroj a licencia pod poľom, autor a licencia pod fotkou, zdroje pod kartou) | `app/public/data/` (v gite), `export_static` |
| `paths.json` | 7 trás tímu so zastávkami; čiary úsekov (`segments`, `variants` pre 4 profily) vedené po sieti ciest OSM | trasa a zastávky **CC-BY-4.0** (pole `licence`); čiary úsekov **ODbL-1.0** (odvodené z OSM) | stránka trasy: „Dáta: tím SATS-SEO-GIS (CC-BY-4.0)“, poznámka o čiare z OpenStreetMap a pätička mapy | `app/public/data/` (v gite), `export_static` |
| `peaks.geojson` | 6 vrcholov (názov, výška, poloha) | **CC-BY-4.0** (`team_curated`) | súbor ani stránka vrcholu zdroj a licenciu zatiaľ neuvádzajú (známy nedostatok datasetu v0) | `app/public/data/` (v gite), ručne |
| `graph/<profil>.json` | graf ciest z OSM pre prepočet trasy na webe: uzly a úseky s dĺžkou, časom a cenou pre profil (T5-21) | **ODbL-1.0** (odvodené z OSM, share-alike) | „© OpenStreetMap contributors“ (pole `attribution` v súbore; web ju už uvádza v pätičke mapy) | `app/public/data/graph/` |
| `sats.pmtiles` | vrstvy `paths` (úseky trás po sieti OSM) a `pois` (všetky schválené miesta) z `marts.mart_tiles` | **ODbL-1.0** (odvodené z OSM, share-alike), kurátorské miesta tímu CC-BY-4.0 | „© OpenStreetMap contributors“ · „SATS-SEO-GIS (CC BY 4.0)“ v metadátach dlaždíc → pätička mapy | snapshot `data/snapshot/tiles/` (manifest s licenciami a SHA256), web `/tiles/` (T4-04, T4-05) |

✓ = licencia overená na Zenodo zázname 2026-11-04 (T1-17): DS1 aj DS6 sú v zázname
[10.5281/zenodo.7611876](https://doi.org/10.5281/zenodo.7611876) (v2.0) pod **CC BY 4.0**; DOI, autori a text
atribúcie sú v [`data/SOURCES.md`](../../data/SOURCES.md). Riadky z DS1/DS6 ostávajú v `staging` (status
`candidate`), kým sa neimportuje plný súbor a nespracuje ich `promote`.

## Pravidlá oddelenia

1. Tabuľky odvodené z OSM (ODbL) sa držia oddelene od CC BY obsahu; export do PMTiles obsahuje iba ODbL + PD + CC0/CC BY s atribúciou.
2. `PROPRIETARY` dáta partnerov nikdy nejdú do verejných dlaždíc ani SSG stránok.
3. Atribúcie sa zobrazujú v pätičke mapy a na stránke `/o-projekte/` (šprint 2).

## História

| Dátum | Zmena | Kto |
|---|---|---|
| 2026-10-30 | založenie registra, 9 zdrojov, 5 licencií | tím |
| 2026-11-04 | `wikidata` importovaná (S2-3); `sopsr` a `pusr` (obe CC-BY-4.0) pridané (T2-08) | Leon Rado |
| 2026-11-17 | `wikimedia_commons`: autor a licencia každého obrázka POI (T3-12) | Leon Rado |
| 2026-12-04 | odvodený export `sats.pmtiles` zo snapshotu DB, licenčná brána a atribúcia v dlaždiciach (T4-04, T4-05) | Leon Rado |
| 2026-12-19 | kontrola pred zmrazením datasetu v0: odvodené exporty `pois.json`, `paths.json`, `peaks.geojson`, test úplnosti registra, doplnený `data/SOURCES.md` (T5-01) | Leon Rado |
| 2026-12-20 | odvodený export `graph/<profil>.json` – graf ciest z OSM pre prepočet trasy na webe (T5-21) | Leon Rado |

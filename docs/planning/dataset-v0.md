# Dataset v0 – zmrazená verzia dát (S5-1)

*Zodpovedá: Leon Radó · kontrola T5-01 dňa 2026-12-19 · tag a release T5-02*

Dataset v0 je skontrolovaná verzia dát, nad ktorou beží demo a kontrolný bod KB2. Je označená git tagom, takže sa
k nej dá kedykoľvek vrátiť, aj keď sa dáta na `main` ďalej menia.

- **Tag:** `data-v0` na vetve `main`
- **Release s poznámkami:** https://github.com/team-17-fiit/sats-seo-gis/releases/tag/data-v0
- **Návrat k verzii:** `git checkout data-v0` (všetky súbory nižšie sú v gite)

## Čo je zmrazené

Všetko, čo web používa: miesta, trasy, príbehové karty a dáta pre dlaždice.

| Súbor | Obsah | SHA256 |
|---|---|---|
| `app/public/data/pois.json` | 38 miest (zastávky trás, všetky tier 1, 6 UNESCO), z toho 11 s príbehovou kartou a 10 s fotkou | `36f95be9104050f9535c0251fc25e0e2b6c500b636ffb19b2df50e10c22a5d60` |
| `app/public/data/paths.json` | 7 trás, 60 zastávok, 53 úsekov; každý úsek v 4 profiloch (pešo, bicykel, auto po diaľnici, auto po okreskách) | `78274076a431d788eeb01939b457d33d178f98a14d7e5143ce4a4a4de60ab7f0` |
| `app/public/data/peaks.geojson` | 6 vrcholov | `01dd15f817e2945be1f11d247f0c0474699e7e10fedf302548edbf2d91cc42c8` |
| `data/snapshot/tiles/pois.geojsonl.gz` | 30 108 schválených miest pre vrstvu `pois` (38 tier 1, 5 638 tier 2, 24 432 tier 3; 33 kategórií) | `ee65eecb20ccb59cb14640fccdb9fd9e4192f909453558482142a4294999bf19` |
| `data/snapshot/tiles/paths.geojsonl.gz` | 212 čiar pre vrstvu `paths` (53 úsekov × 4 profily) | `422a2e770b853bb0821bb16711c86a00744eafcbaf559ccc1f62a075edf73464` |
| `data/snapshot/tiles/manifest.json` | dátum, SHA256 oboch vrstiev a licencie snapshotu | – (súčty vrstiev sú v ňom) |
| `data/seed/paths.json` | ručne písané trasy a zastávky (vstup) | `18d511c9a0842f851cf724a41c5b4f1a7e21805db9b56f56a81b796a08eba020` |
| `data/seed/stories.json` | ručne písané príbehové karty (vstup) | `c96213fa76c1a1702bfb648b28f4fef335b9843e04bc50ad04732f6c1930a35e` |

Súčty sú z obsahu v gite (konce riadkov LF): `git show data-v0:<súbor> | sha256sum`.
Dlaždice `sats.pmtiles` v gite nie sú; nasadenie ich vyrobí zo snapshotu po overení SHA256 z `manifest.json`
a manifest zverejní ako `/tiles/manifest.json`.

## Z čoho dáta vznikli

| Vstup | Verzia |
|---|---|
| OpenStreetMap | Geofabrik `slovakia-latest.osm.pbf`, stav OSM k **2026-11-09 21:22 UTC** (replikačná sekvencia 4964), stiahnuté 2026-11-10, SHA256 `7042234b3ea611c92ae812b3c4ff46451385020077243aec905eeb9d089702a0` |
| Wikidata, ŠOP SR, PÚSR, GeoNames, Natural Earth | stiahnuté 2026-11-10 |
| Wikimedia Commons (autor a licencia fotiek) | stiahnuté 2026-11-21 |
| Trasy, zastávky a príbehové karty tímu | `data/seed/` v tomto tagu |

SHA256 všetkých stiahnutých súborov sú v [`data/SOURCES.md`](../../data/SOURCES.md#overené-sha256-dataset-freeze).

## Zdroje a licencie

| Zdroj | Licencia | Čo z neho v dátach je |
|---|---|---|
| OpenStreetMap (`osm`) | ODbL 1.0 | 30 070 miest v dlaždiciach, čiary všetkých úsekov trás, otváracie hodiny 6 zastávok |
| Tím SATS-SEO-GIS (`team_curated`) | CC BY 4.0 | 7 trás, 38 zastávok, 6 vrcholov |
| Wikidata (`wikidata`) | CC0 1.0 | opis a obrázok pri 10 zastávkach |
| Wikimedia Commons (`wikimedia_commons`) | podľa fotky: CC BY-SA 4.0 / 3.0 / 2.5, CC BY 3.0, public domain | autor a licencia 10 fotiek |
| Slovenská Wikipédia (`wikipedia_sk`) | CC BY-SA 4.0 | texty 11 príbehových kariet (Hlavná os) |
| ŠOP SR (`sopsr`), Pamiatkový úrad SR (`pusr`) | CC BY 4.0 | názov chráneného územia pri 8 a pamiatkového územia pri 17 zastávkach |
| Natural Earth (`naturalearth`) | public domain | hranica SR a krajov (kontrola rozsahu, kraj miesta v API) |

Povinnosti licencií a úplný zoznam zdrojov: [licenčný register](data-licence-register.md).

## Kontroly pred zmrazením (T5-01)

| Kontrola | Príkaz | Výsledok |
|---|---|---|
| Dátové kontrakty nad DB | `python -m pipelines.validate` | 16 kontraktov bez porušenia, 3 varovania (nedostatky 1 – 3) |
| Export pre web (geometria, zdroje, licencie) | `python -m pipelines.geocheck` | 0 chýb, 5 varovaní (nedostatky 3 a 7) |
| Snapshot dlaždíc | `python -m pipelines.export_tiles --from-snapshot` | SHA256 sedí, licencie len ODbL 1.0 a CC BY 4.0 |
| Úplnosť licenčného registra | `pytest tests/test_licence_register.py` | každý zdroj a licencia z dát webu aj z DB je v registri a v `data/SOURCES.md` |
| Opakovateľnosť exportu | `make export` dvakrát po sebe | rovnaké súbory na bajt |
| Testy nad PostGIS a dlaždice | CI joby `data-contract` a `tiles` | bežia pri každom PR (dlaždice do 40 MB) |

Pri kontrole sa opravilo:

- **58 miest s menom bez písmena** („01“, „1885“, „1914-1918“ – čísla zastavení a letopočty z OSM) bolo schválených
  a kreslilo sa na mape. `promote` ich teraz necháva ako kandidátov a stráži to kontrakt
  `poi_approved_name_without_letter`. Schválených miest je 30 108 (predtým 30 166).
- **`data/SOURCES.md`** nemal zdroje `team_curated`, `naturalearth`, `sopsr`, `pusr`, `openfreemap` a `natura2000`
  pod kódmi z registra a tabuľka SHA256 bola prázdna.
- **Licenčný register** nemal exporty `pois.json`, `paths.json` a `peaks.geojson`.
- **Zdroj a licenciu** miesta, fotky a príbehovej karty teraz kontroluje `geocheck` pri každom exporte.

## Známe nedostatky

Nestihli sa opraviť do zmrazenia; verzia v0 ich obsahuje.

| # | Nedostatok | Dopad |
|---|---|---|
| 1 | 207 schválených miest leží viac ako 2 km za hranicou SR (extrakt Geofabrik presahuje hranicu, import orezáva len obdĺžnikom) | sú na mape, v API nemajú kraj |
| 2 | 355 dvojíc miest s rovnakým názvom do 50 m – dva objekty v OSM, často s inou kategóriou (vrchol a vyhliadka, hrad a múzeum v ňom) | dva body s rovnakým názvom na mape pri veľkom priblížení |
| 3 | Dĺžka trasy v `data/seed/paths.json` sa pri 4 trasách líši od čiary o viac ako 25 %: Malokarpatská vínna cesta 60 km vs. 120 km, Považská hradná cesta 140 vs. 348 km, Cesta Márie 450 vs. 1 100 km, Medvedí chodník 80 vs. 23 km; EV6/EV13 Váh dĺžku nemá | stránka trasy ukazuje dĺžku zo seedu; skutočné dĺžky podľa profilu sú v `variants` |
| 4 | Čiary trás spájajú zastávky po sieti ciest a chodníkov z OSM, nemusia ísť po značenej trase | čiara je orientačná |
| 5 | Časy profilov sú orientačné: rýchlosť len podľa typu cesty, bez prevýšenia, jednosmerky sa ignorujú | skutočný čas sa bude líšiť |
| 6 | Pri profile auto majú 4 zastávky priamu spojnicu k ceste dlhšiu ako 300 m (Slovenský raj – tiesňavy 1 875 m, Vihorlat – medvedí chodník 1 296 m, Malá Fatra – Vrátna dolina 822 m, Kopčany – kostol sv. Margity 472 m) | k zastávke sa autom nedá dôjsť, posledný úsek je čiara vzduchom |
| 7 | Fotka Devína (`Devin02.jpg`) nemá na Wikimedia Commons autora v metadátach | pod fotkou je licencia a odkaz na stránku súboru, meno autora chýba |
| 8 | `peaks.geojson` nemá polia zdroj a licencia a stránka vrcholu ich neuvádza | 6 vrcholov bez atribúcie (dáta tímu, CC BY 4.0) |
| 9 | Príbehové karty má len 11 zastávok Hlavnej osi a len po slovensky | ostatných 27 zastávok a anglická verzia sú bez karty |
| 10 | Opis a fotku z Wikidata má 10 z 38 zastávok, otváracie hodiny 6, nadmorskú výšku žiadna | stránky ostatných miest sú chudobnejšie |
| 11 | rurAllure DS1/DS6 beží len nad vzorkou (2 kandidáti, nezverejnení), Natura 2000 sa neimportuje | pútnické trasy pilotu B nie sú z plných dát |
| 12 | OSM extrakt je z 9. 11. 2026 | zmeny v OSM za posledných 6 týždňov v dátach nie sú |

## Ako kontrolu zopakovať

```bash
cd backend
python -m pipelines.validate                       # kontrakty nad DB (po `make data`)
python -m pipelines.geocheck                       # export pre web
python -m pipelines.export_tiles --from-snapshot   # SHA256 a licencie snapshotu
pytest -q && pytest -q -m db                       # unit testy a testy nad PostGIS
```

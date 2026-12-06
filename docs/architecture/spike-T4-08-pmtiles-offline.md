# Spike T4-08: cache dlaždíc PMTiles v service workeri

- **Úloha:** T4-08 (S4-3 Offline režim webu), riešiteľ Matúš Vrábel
- **Dátum:** 2026-12-06
- **Otázka:** Dá sa vlastný súbor dlaždíc `sats.pmtiles` používať bez pripojenia cez service worker
  z T4-06/T4-07, a čo tomu chýba, aby mapa fungovala offline celá?

## Ako pmtiles.js číta súbor

`sats.pmtiles` (~2–38 MB) sa nesťahuje celý. Knižnica `pmtiles` číta kúsky cez HTTP Range:
hlavičku (`bytes=0-16383`), potom adresáre a nakoniec jednotlivé dlaždice. Server odpovedá
`206 Partial Content` s `Content-Range` a `ETag`. Pri tom istom súbore sa pre tú istú dlaždicu
pýta vždy na ten istý rozsah.

## Zistenia

| # | Zistenie | Dôsledok |
|---|---|---|
| 1 | Cache API odmietne uložiť odpoveď 206 (`cache.put` hodí chybu). | Kúsok sa ukladá ako 200 s pôvodnými `Content-Range` a `ETag`; z cache sa vráti znova ako 206. |
| 2 | Kľúč v Cache API je len URL – hlavičku `Range` ani `#fragment` nerozlišuje. | Rozsah je v query kľúča: `…/sats.pmtiles?sw-range=0-16383`. |
| 3 | Rozsahy sú pri rovnakom súbore stále rovnaké. | Stačí presná zhoda kľúča, netreba skladať kúsky z väčších rozsahov. |
| 4 | Každé nasadenie mení súbor (nový snapshot dát) a tým aj `ETag`. Staré adresáre k novým dlaždiciam nepasujú. | Keď sieť vráti iný `ETag`, kúsky starého súboru sa zmažú. pmtiles.js sám kontroluje `ETag` medzi kúskami. |
| 5 | Dlaždica má ~1–50 kB, celé Slovensko ~38 MB (rozpočet v CI 40 MB). | Neukladá sa vopred nič, len prečítané kúsky; strop 400 kúskov (rádovo 5–15 MB). |
| 6 | Lokálny `npm run preview` Range nepodporoval (posielal celý súbor so stavom 200). | `scripts/preview.mjs` vie Range (206, `Content-Range`, `ETag`) ako GitHub Pages; E2E test môže overiť skutočný SW. |
| 7 | **Podkladová mapa a jej štýl sú z `tiles.openfreemap.org`** (iná doména, SW ju nespracúva). Bez siete MapLibre nenačíta štýl a mapa sa nezobrazí vôbec – ani s uloženými vlastnými dlaždicami. | Offline mapa začne fungovať až s vlastnou podkladovou mapou na našom webe (**T4-01, T4-02**). Dovtedy cache dlaždíc pripraví všetko na našej strane. |

## Rozhodnutie (implementované v `app/sw/sw.template.js`, `handleTilesRequest`)

- **Sieť má prednosť** (network-first): online je mapa vždy aktuálna, SW odpoveď nemení, len si uloží kópiu.
  Bez siete vráti uložený kúsok; kúsok, ktorý návštevník nevidel, skončí rovnakou chybou ako bez SW.
- Ukladá sa len skutočná čiastočná odpoveď 206. Ak server Range ignoruje (200, celý súbor), neukladá sa nič.
- Požiadavka bez Range alebo s otvoreným rozsahom (`bytes=100-`) ide priamo na sieť.
- Cache `sats-tiles-v1`, strop `TILES_MAX_ENTRIES = 400`, znovu prečítaný kúsok sa posunie medzi najnovšie
  (hlavička súboru tak nevypadne).

### Zvažované a zamietnuté

- **Cache-first:** šetrí dáta, ale po nasadení by mapa kombinovala staré a nové kúsky, kým sa nezistí nový `ETag`.
- **Stiahnuť celý súbor vopred:** 38 MB pri prvej návšteve je proti rozpočtom výkonu a proti rozhodnutiu z T4-07
  (ukladať len to, čo návštevník otvoril). Patrí do „offline balíčka regiónu“ (ADR-0002, LS).
- **IndexedDB / OPFS + vlastný `Source` pre pmtiles.js:** viac kontroly nad veľkosťou, ale dlaždice by obchádzali
  HTTP a SW; zbytočne zložité, kým nemáme offline balíček regiónu.

## Overenie

- Unit testy (napodobený SW, `app/scripts/build-sw.test.mjs`): 206 zo siete a kópia, offline 206 s pôvodným
  `Content-Range` a `ETag`, chyba bez uloženého kúska, nový `ETag` zmaže staré kúsky, 200 sa neukladá, strop 400.
- E2E (skutočný SW v Chrome, `app/tests/offline.spec.js`): požiadavku `.pmtiles` s Range obsluhuje SW; s dlaždicami
  v builde (`out/tiles/sats.pmtiles`) prečítaný kúsok funguje bez siete, neprečítaný nie. V CI vytvorí testovací
  súbor dlaždíc (náhodné bajty, 64 kB) krok v `ci.yml` pred E2E – SW obsah súboru nečíta, stačí Range.

## Čo ostáva (návrh úloh)

1. ✅ **T4-01/T4-02:** vlastná podkladová mapa (`basemap.pmtiles`), štýl v kóde, písma a ikony na našom webe.
2. ✅ SW: podkladová mapa ide cez ten istý `handleTilesRequest`, písma a ikony `/map/` cache-first (`sats-map-v1`, T4-02).
   Overené v Chrome: navštívená stránka miesta zobrazí mapu aj bez pripojenia.
3. Offline balíček regiónu (ADR-0002, LS): tlačidlo „uložiť trasu offline“ stiahne kúsky dlaždíc okolo trasy vopred.

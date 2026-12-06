# Záťažové testy API v k6 (T4-13, S4-5)

**Účel:** overiť, že REST API (`/api/v1`) pod záťažou odpovedá rýchlo a bez chýb. Cieľ z dokumentácie
(kap. 5.8, obr. 5.8 a tab. 5.3): **API p95 < 300 ms**. K1–K4 merajú web (Lighthouse, LCP, CLS); táto brána
stráži API, z ktorého web dopĺňa „miesta v okolí“, filtre a vyhľadávanie.
**Nástroj:** [Grafana k6](https://grafana.com/docs/k6/latest/) v Dockeri (`grafana/k6:2.4.0`). Netreba ho
inštalovať, stačí Docker.
**Skript:** [`backend/load/api.js`](../backend/load/api.js)

## Čo test robí

Každá iterácia pošle jednu požiadavku. Mix kopíruje, ako API naozaj volá web. Hodnoty (slugy, súradnice,
kategórie, kraje) sú zo seedu `data/seed/*.json`.

| Endpoint (tag `endpoint`) | Podiel | Požiadavka | Kontrola |
|---|---|---|---|
| `pois_near` | 30 % | `/pois?near=lat,lon&r=2000/5000/10000[&category=]`, okolie miesta (NearbyPois) | 200, zoznam |
| `pois_filter` | 15 % | `/pois?category=&region=&limit=100`, filtre na úvode (T4-17) | 200, zoznam |
| `pois_search` | 15 % | `/pois?q=zamok&limit=20`, vyhľadávanie (T4-16), aj bez diakritiky | 200, zoznam |
| `poi_detail` | 12 % | `/pois/{slug}` | 200, správny slug |
| `path_detail` | 8 % | `/paths/{slug}` | 200, má zastávky |
| `paths` | 5 % | `/paths` | všetkých 7 trás |
| `regions_categories` | 5 % | `/regions` + `/categories` | 8 krajov, zoznam |
| `health` | 4 % | `/health` | `status: ok` |
| `not_found` | 3 % | neznáma trasa / miesto | 404 |
| `bad_request` | 3 % | zlé `near`, `near`+`q`, zlý kraj, krátke `q`, polomer nad 50 km | 422 (nie 500) |

**Brány (thresholds):** ak niektorá neprejde, k6 skončí kódom 99 a CI je červené.

- `http_req_duration` p(95) < 300 ms, **celkovo aj pre každý endpoint zvlášť** (pomalý endpoint sa nestratí v priemere),
- `http_req_failed` < 1 % (404 a 422 v negatívnych prípadoch sú očakávané a nerátajú sa),
- `checks` > 99 % (stav aj obsah odpovede, nielen rýchlosť),
- `dropped_iterations` = 0 (k6 stihol poslať každú plánovanú požiadavku, teda API nie je preťažené).

Hranica sa dá zmeniť cez `P95_MS`. **Kontrola kontroly:** CI spustí test s `P95_MS=1` a overí, že skončí
kódom 99. Brána, ktorá nevie zlyhať, nič nestráži (testing.md, pravidlo 6).

## Profily

| Profil | Záťaž | Kde beží | Proti čomu |
|---|---|---|---|
| `smoke` | 10 req/s, 30 s (`DURATION`) | každý PR, `ci.yml` → job `api-load` | API v režime `file` (bez DB) |
| `load` | nábeh na 50 req/s, 3 min držať | každú noc 02:30 UTC a ručne, `load-test.yml` | PostGIS + API z `backend/Dockerfile` |
| `stress` | 100 → 200 → 300 req/s | ručne (`load-test.yml`, voľba profilu) | to isté; hľadá hranicu, prekročenie prahov beh nezhodí |

Používa sa *arrival-rate* executor: záťaž je daná počtom požiadaviek za sekundu, nie počtom používateľov.
Pomalé API preto nezníži záťaž samo sebe a p95 je poctivé.

## Spustenie lokálne

Na Windows aj Linuxe stačí Docker (make, k6 ani osm2pgsql netreba):

```bash
# celé nad PostGIS: DB + API z Dockerfile, ETL nad fixtures (raz), k6
docker compose up -d --build db api
docker compose run --rm etl
docker compose run --rm k6 run -e PROFILE=load backend/load/api.js     # smoke | load | stress
```

Proti API spustenému cez `make api` alebo `uvicorn` (režim `file`):

```bash
make load-smoke            # alebo load-test, load-stress
# bez make (Git Bash):
MSYS_NO_PATHCONV=1 docker run --rm -v "$(pwd -W):/w" -w /w grafana/k6:2.4.0 run \
  -e BASE_URL=http://host.docker.internal:8000 backend/load/api.js
```

Súhrn sa vypíše na konci behu. Celý JSON a text sú v `backend/load/results/k6-<profil>.{json,txt}`
(v `.gitignore`); v CI sú v artefakte `k6-smoke` / `k6-load` a v Summary behu.

## Namerané výsledky

Lokálne 6. 12. 2026, Docker Desktop (Windows 11), API z `backend/Dockerfile` (1 worker uvicorn, pool 5 spojení),
PostGIS 16 s dátami z `make data-fixtures` (39 miest, 7 trás).

| Profil | Úložisko | Požiadavky | p95 | p99 | max | Chyby | Checks | Vypadnuté |
|---|---|---|---|---|---|---|---|---|
| smoke | file | 321 (10,7/s) | 5,1 ms | 7,0 ms | 10,3 ms | 0 % | 100 % | 0 |
| load | PostGIS | 11 946 (44,2/s) | 2,6 ms | 2,9 ms | 16,5 ms | 0 % | 100 % | 0 |
| stress (až 300 req/s) | PostGIS | 42 811 (158,6/s priemer) | 2,3 ms | 2,6 ms | 15,1 ms | 0 % | 100 % | 0 |

p95 je pri všetkých endpointoch 1,3–2,8 ms (PostGIS), teda ~100× pod bránou. Jeden worker s poolom
5 spojení zvládol aj 300 req/s bez vypadnutých požiadaviek. Prepis do iného jazyka, ktorý ADR-0004 pripúšťa
„podľa meraní (k6)“, preto zatiaľ nie je potrebný.

**Obmedzenia merania:** databáza s fixtures je malá (39 miest; cieľ K10 je ≥ 500, stretch ≥ 1 500).
Klient aj server bežali na tom istom počítači, takže v číslach nie je sieť ani TLS. Po naplnení DB
skutočnými dátami (`make data`) treba `load` a `stress` zopakovať a doplniť sem ďalší riadok. Nočný
`load-test.yml` beží na runneri GitHubu, jeho výsledky sú v artefaktoch.

### Nález: 500 na `/regions` a `/categories` v Docker image (opravené)

Prvý beh `load` nad PostGIS mal **9 % chýb**: `/regions` a `/categories` vracali 500
(`FileNotFoundError: /data/seed/regions.json`). API číta názvy krajov a kategórií z `data/seed/`, ale
`backend/Dockerfile` kopíroval len `backend/app` a `backend/pipelines`. Režim `file` a unit testy to
neodhalili, lebo bežia priamo z repa. **Oprava:** build kontext v `docker-compose.yml` je koreň repa,
Dockerfile kopíruje aj `data/seed/` a `.dockerignore` púšťa do kontextu len potrebné súbory. Nočný
`load-test.yml` testuje práve tento image, takže podobná chyba sa už nedostane ďalej nepovšimnutá.

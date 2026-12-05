"""Export vrstiev z PostGIS pre generovanie dlaždíc (T3-07, T4-04).

marts.mart_tiles -> data/processed/tiles/<vrstva>.geojsonl (GeoJSON po riadkoch, vstup pre tippecanoe).
Súbory sú build artefakty (kap. 6.4, pravidlo 5): nie sú v gite, rovnaká DB dá rovnaké súbory.
Dlaždice z nich (tippecanoe -> PMTiles z5–z15, kap. 5.1.3) vyrába samostatný krok (build_tiles).

Nasadenie nemá PostGIS, preto sa z DB zapíše snapshot do gitu (data/snapshot/tiles/: vrstvy .geojsonl.gz
+ manifest.json so SHA256, počtami a licenciami). Nasadenie z neho po overení SHA256 vyrobí dlaždice.

    python -m pipelines.export_tiles                  # z PostGIS (marts.mart_tiles) do data/processed/tiles
    python -m pipelines.export_tiles --snapshot       # z PostGIS + snapshot do data/snapshot/tiles (make export)
    python -m pipelines.export_tiles --from-snapshot  # bez DB, zo snapshotu (nasadenie na GitHub Pages)
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import json
import sys
from collections import Counter
from contextlib import ExitStack
from pathlib import Path

from .common import DATA_DIR, connect

OUT_DIR = DATA_DIR / "processed" / "tiles"
SNAPSHOT_DIR = DATA_DIR / "snapshot" / "tiles"
MANIFEST = "manifest.json"
LAYERS = ("paths", "pois")
# od akého zoomu sa POI zobrazí podľa tieru (T1 flagship hneď, T3 služby až zblízka); rozsah z5–z15
MINZOOM = {1: 5, 2: 9, 3: 12}
# licenčný register, pravidlá 1–2: do PMTiles smie iba ODbL + PD + CC0/CC BY, PROPRIETARY nikdy
TILE_LICENCES = {"ODbL-1.0", "CC-BY-4.0", "CC0-1.0", "PD"}


class SnapshotError(Exception):
    """Snapshot nesedí s manifestom alebo obsahuje licenciu, ktorá do dlaždíc nesmie."""


def feature(props: dict, licence: str, tier: int | None, geometry: dict) -> dict:
    """Jeden GeoJSON prvok; licencia ide do vlastností kvôli atribúcii, tier určuje minzoom pre tippecanoe."""
    out = {"type": "Feature", "properties": {**props, "licence": licence}, "geometry": geometry}
    if tier is not None:
        out["tippecanoe"] = {"minzoom": MINZOOM[tier]}
    return out


def write_layers(rows, out_dir=OUT_DIR) -> dict[str, int]:
    """rows: (layer, props, licence, tier, geojson) zoradené podľa vrstvy a id. Vráti počet prvkov na vrstvu."""
    out_dir.mkdir(parents=True, exist_ok=True)
    counts = dict.fromkeys(LAYERS, 0)
    with ExitStack() as stack:
        files = {
            layer: stack.enter_context(open(out_dir / f"{layer}.geojsonl", "w", encoding="utf-8", newline="\n"))
            for layer in LAYERS
        }
        for layer, props, licence, tier, geojson in rows:
            line = json.dumps(feature(props, licence, tier, json.loads(geojson)), ensure_ascii=False, sort_keys=True)
            files[layer].write(line + "\n")
            counts[layer] += 1
    return counts


def licence_counts(src_dir: Path) -> dict[str, int]:
    """Počet prvkov podľa licencie vo všetkých vrstvách."""
    counts: Counter[str] = Counter()
    for layer in LAYERS:
        with open(src_dir / f"{layer}.geojsonl", encoding="utf-8") as f:
            counts.update(json.loads(line)["properties"]["licence"] for line in f if line.strip())
    return dict(sorted(counts.items()))


def write_snapshot(src_dir: Path, snap_dir: Path, licences: dict[str, dict], created: str) -> dict:
    """Vrstvy z src_dir -> snap_dir/<vrstva>.geojsonl.gz + manifest.json. Rovnaké vrstvy dajú rovnaké .gz súbory.

    licences: {kód: {name, url, attribution}} z canonical.licence – do manifestu kvôli atribúcii.
    """
    counts = licence_counts(src_dir)
    forbidden = sorted(set(counts) - TILE_LICENCES)
    if forbidden:
        raise SnapshotError(f"licencie mimo registra pre dlaždice: {forbidden}")
    snap_dir.mkdir(parents=True, exist_ok=True)
    layers = {}
    for layer in LAYERS:
        data = (src_dir / f"{layer}.geojsonl").read_bytes()
        packed = gzip.compress(data, compresslevel=9, mtime=0)  # mtime=0: bez času v hlavičke, bajtovo rovnaké
        (snap_dir / f"{layer}.geojsonl.gz").write_bytes(packed)
        layers[layer] = {
            "file": f"{layer}.geojsonl.gz",
            "features": data.count(b"\n"),
            "sha256": hashlib.sha256(packed).hexdigest(),
        }
    # rovnaké dáta = rovnaký snapshot aj s dátumom (opakovaný `make export` nemá zbytočný diff v gite)
    old = snap_dir / MANIFEST
    if old.exists() and json.loads(old.read_text(encoding="utf-8")).get("layers") == layers:
        created = json.loads(old.read_text(encoding="utf-8"))["created"]
    manifest = {
        "created": created,
        "source": "marts.mart_tiles",
        "layers": layers,
        "licences": {code: {"features": n, **licences.get(code, {})} for code, n in counts.items()},
    }
    text = json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    (snap_dir / MANIFEST).write_text(text, encoding="utf-8", newline="\n")
    return manifest


def read_snapshot(snap_dir: Path, out_dir: Path) -> dict:
    """Overí SHA256 a licencie podľa manifestu a rozbalí vrstvy do out_dir (vstup pre build_tiles)."""
    manifest = json.loads((snap_dir / MANIFEST).read_text(encoding="utf-8"))
    forbidden = sorted(set(manifest["licences"]) - TILE_LICENCES)
    if forbidden:
        raise SnapshotError(f"licencie mimo registra pre dlaždice: {forbidden}")
    out_dir.mkdir(parents=True, exist_ok=True)
    for layer in LAYERS:
        entry = manifest["layers"][layer]
        packed = (snap_dir / entry["file"]).read_bytes()
        if hashlib.sha256(packed).hexdigest() != entry["sha256"]:
            raise SnapshotError(f"{entry['file']}: SHA256 nesedí s manifestom")
        (out_dir / f"{layer}.geojsonl").write_bytes(gzip.decompress(packed))
    return manifest


def export_from_db(out_dir: Path = OUT_DIR) -> dict[str, int]:
    with connect() as conn, conn.cursor() as cur:
        cur.execute(
            """SELECT layer, props, licence, tier, ST_AsGeoJSON(geom, 6)
               FROM marts.mart_tiles ORDER BY layer, feature_id"""
        )
        return write_layers(cur, out_dir)


def licence_info() -> dict[str, dict]:
    with connect() as conn, conn.cursor() as cur:
        cur.execute("SELECT code, name, url, attribution FROM canonical.licence ORDER BY code")
        return {code: {"name": name, "url": url, "attribution": attr} for code, name, url, attr in cur.fetchall()}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--snapshot", action="store_true", help="z DB aj snapshot do data/snapshot/tiles")
    mode.add_argument("--from-snapshot", action="store_true", help="bez DB, zo snapshotu v data/snapshot/tiles")
    args = parser.parse_args()

    try:
        if args.from_snapshot:
            manifest = read_snapshot(SNAPSHOT_DIR, OUT_DIR)
            counts = {layer: manifest["layers"][layer]["features"] for layer in LAYERS}
            print(f"Snapshot z {manifest['created']} overený (SHA256), licencie {sorted(manifest['licences'])}")
        else:
            counts = export_from_db()
            if args.snapshot:
                write_snapshot(OUT_DIR, SNAPSHOT_DIR, licence_info(), dt.date.today().isoformat())
                print(f"Snapshot -> {SNAPSHOT_DIR}")
    except SnapshotError as e:
        sys.exit(f"Dlaždice: {e}")
    print("Dlaždice – export vrstiev:", ", ".join(f"{k} {v}" for k, v in counts.items()), f"-> {OUT_DIR}")


if __name__ == "__main__":
    main()

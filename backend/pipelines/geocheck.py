"""Geodátové kontroly exportu pre web (T2-11): app/public/data/paths.json, pois.json, peaks.geojson.
Pri trasách aj varianty podľa profilu – pešo, bicykel, auto po diaľnici, auto po okreskách (T5-13).
Pri miestach aj zdroj a licencia miesta, fotky a príbehovej karty (T5-01).

Dopĺňa SQL kontrakty v data/db/checks.sql (tie bežia nad DB). Tu sa kontroluje to, čo naozaj
ide na web – bez DB, takže to beží aj v `backend-lint-unit` a pred zápisom v `export_static`.

    python -m pipelines.geocheck            # kontrola súborov v app/public/data, exit 1 pri chybe

Graf ciest pre prepočet trasy na webe (T5-21, app/public/data/graph/<profil>.json) kontroluje `check_graph`.

Úroveň `error` zhodí beh, `warn` sa len vypíše (dáta treba skontrolovať, ale nie sú rozbité).
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from pathlib import Path

from .common import APP_DATA_DIR, in_slovakia_bbox
from .export_graph import ISLAND_M, decode
from .network import PROFILES, distance_m

GAP_M = 50  # max. medzera medzi koncom úseku a začiatkom ďalšieho / zastávkou
STOP_TO_LINE_M = 200  # zastávka musí byť takto blízko čiary svojej trasy
DUPLICATE_M = 50  # rovnaký názov bližšie ako toto = pravdepodobne duplicitné miesto
LENGTH_TOLERANCE = 0.25  # dĺžka trasy z geometrie vs. length_km (len varovanie)
ELEVATION_RANGE = (90, 2660)  # najnižší bod SR ~94 m (Klin nad Bodrogom), najvyšší 2655 m (Gerlach)
GRAPH_MAX_MB = 5  # jeden profil; web súbor sťahuje, až keď návštevník trasu upraví
GRAPH_KEYS = {"version", "profile", "licence", "attribution", "origin", "scale", "nodes", "edges"}

Coord = list[float]  # [lon, lat]


@dataclass(frozen=True)
class Issue:
    level: str  # "error" | "warn"
    code: str
    where: str
    detail: str

    def __str__(self) -> str:
        mark = "✗" if self.level == "error" else "⚠"
        return f"  {mark} {self.code} [{self.where}]: {self.detail}"


def _pt(lon: float, lat: float) -> tuple[float, float]:
    return (lon, lat)


def _bad_coord(c) -> bool:
    """Bod mimo SR alebo s prehodeným lat/lon (prehodené súradnice SR padnú mimo bbox)."""
    return not (isinstance(c, list | tuple) and len(c) >= 2 and in_slovakia_bbox(c[0], c[1]))


def _point_to_segment_m(p: Coord, a: Coord, b: Coord) -> float:
    """Vzdialenosť bodu od úsečky a-b v metroch (lokálna rovinná projekcia)."""
    import math

    k = math.cos(math.radians(p[1])) * 111_320
    ax, ay = (a[0] - p[0]) * k, (a[1] - p[1]) * 111_320
    bx, by = (b[0] - p[0]) * k, (b[1] - p[1]) * 111_320
    dx, dy = bx - ax, by - ay
    seg2 = dx * dx + dy * dy
    t = 0.0 if seg2 == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / seg2))
    return math.hypot(ax + t * dx, ay + t * dy)


def _distance_to_lines_m(p: Coord, lines: list[list[Coord]]) -> float:
    best = float("inf")
    for line in lines:
        if len(line) == 1:
            best = min(best, distance_m(_pt(*p[:2]), _pt(*line[0][:2])))
        for a, b in zip(line, line[1:], strict=False):
            best = min(best, _point_to_segment_m(p, a, b))
    return best


def _line_length_km(line: list[Coord]) -> float:
    return sum(distance_m(_pt(*a[:2]), _pt(*b[:2])) for a, b in zip(line, line[1:], strict=False)) / 1000


def check_variants(slug: str, variants: dict, segments: list) -> list[Issue]:
    """Varianty trasy podľa profilu (T5-13): všetky profily, každý s dĺžkou, časom a čiarou každého úseku."""
    issues: list[Issue] = []
    missing = [p for p in PROFILES if p not in variants]
    if missing:
        issues.append(Issue("error", "variant_missing_profile", slug, f"chýba {', '.join(missing)} (spusti promote)"))
    for profile, v in variants.items():
        where = f"{slug}/{profile}"
        if profile not in PROFILES:
            issues.append(Issue("error", "variant_unknown_profile", where, "profil nie je v pipelines.network"))
        if not (v.get("length_km") or 0) > 0 or not (v.get("duration_min") or 0) > 0:
            issues.append(
                Issue(
                    "error",
                    "variant_without_length_or_time",
                    where,
                    f"length_km={v.get('length_km')}, duration_min={v.get('duration_min')}",
                )
            )
        lines = v.get("segments") or []
        if len(lines) != len(segments):
            issues.append(
                Issue("error", "variant_segment_count", where, f"{len(lines)} úsekov, trasa ich má {len(segments)}")
            )
        if any(len(line) < 2 for line in lines) or any(_bad_coord(c) for line in lines for c in line):
            issues.append(Issue("error", "variant_bad_geometry", where, "úsek s menej ako 2 bodmi alebo mimo SR"))
    if "foot" in variants and variants["foot"].get("segments") != segments:
        issues.append(Issue("error", "variant_foot_differs", slug, "čiara profilu pešo nie je čiarou trasy (segments)"))
    return issues


def check_paths(paths: list[dict]) -> list[Issue]:
    issues: list[Issue] = []
    seen: set[str] = set()
    for path in paths:
        slug = path.get("slug", "?")
        if slug in seen:
            issues.append(Issue("error", "path_duplicate_slug", slug, "slug trasy sa opakuje"))
        seen.add(slug)

        stops = path.get("stops") or []
        if len(stops) < 2:
            issues.append(Issue("error", "path_too_few_stops", slug, f"{len(stops)} zastávok, treba aspoň 2"))
        seqs = [s.get("seq") for s in stops]
        if seqs != list(range(1, len(stops) + 1)):
            issues.append(Issue("error", "path_stop_seq_invalid", slug, f"poradie zastávok {seqs} nie je 1..n"))
        for s in stops:
            if _bad_coord([s.get("lon"), s.get("lat")]):
                issues.append(
                    Issue(
                        "error",
                        "stop_outside_slovakia",
                        f"{slug}/{s.get('slug')}",
                        f"lat={s.get('lat')}, lon={s.get('lon')}",
                    )
                )

        segments = path.get("segments") or []
        if not segments:
            continue  # trasa bez geometrie = web kreslí priamky; to nie je chyba dát
        if len(segments) > max(len(stops) - 1, 0):
            issues.append(
                Issue("error", "path_too_many_segments", slug, f"{len(segments)} úsekov na {len(stops)} zastávok")
            )
        for i, line in enumerate(segments, start=1):
            if len(line) < 2:
                issues.append(Issue("error", "segment_degenerate", f"{slug}#{i}", f"{len(line)} bodov"))
            bad = [c for c in line if _bad_coord(c)]
            if bad:
                issues.append(
                    Issue(
                        "error", "segment_outside_slovakia", f"{slug}#{i}", f"{len(bad)} bodov mimo SR, napr. {bad[0]}"
                    )
                )
        if any(len(line) < 2 for line in segments) or any(_bad_coord(c) for line in segments for c in line):
            continue  # ďalšie merania by nad rozbitou geometriou nedávali zmysel
        if path.get("variants") is not None:  # export zo seedu (bez DB) varianty nemá
            issues.extend(check_variants(slug, path["variants"], segments))

        for i, (a, b) in enumerate(zip(segments, segments[1:], strict=False), start=1):
            gap = distance_m(_pt(*a[-1][:2]), _pt(*b[0][:2]))
            if gap > GAP_M:
                issues.append(
                    Issue("error", "segment_gap", f"{slug}#{i}->{i + 1}", f"medzera {gap:.0f} m (limit {GAP_M} m)")
                )
        if stops:
            first, last = stops[0], stops[-1]
            d0 = distance_m(_pt(first["lon"], first["lat"]), _pt(*segments[0][0][:2]))
            d1 = distance_m(_pt(last["lon"], last["lat"]), _pt(*segments[-1][-1][:2]))
            if d0 > GAP_M or d1 > GAP_M:
                issues.append(
                    Issue(
                        "error",
                        "path_ends_off_stops",
                        slug,
                        f"začiatok {d0:.0f} m od 1. zastávky, koniec {d1:.0f} m od poslednej (limit {GAP_M} m)",
                    )
                )
        for s in stops:
            d = _distance_to_lines_m([s["lon"], s["lat"]], segments)
            if d > STOP_TO_LINE_M:
                issues.append(
                    Issue(
                        "error",
                        "stop_far_from_path",
                        f"{slug}/{s.get('slug')}",
                        f"{d:.0f} m od čiary trasy (limit {STOP_TO_LINE_M} m)",
                    )
                )

        declared = path.get("length_km")
        if declared:
            measured = sum(_line_length_km(line) for line in segments)
            if abs(measured - float(declared)) > LENGTH_TOLERANCE * float(declared):
                issues.append(
                    Issue(
                        "warn",
                        "path_length_mismatch",
                        slug,
                        f"geometria {measured:.0f} km vs. length_km {float(declared):.0f} km",
                    )
                )
    return issues


def check_pois(pois: list[dict]) -> list[Issue]:
    issues: list[Issue] = []
    seen: set[str] = set()
    lo, hi = ELEVATION_RANGE
    for p in pois:
        slug = p.get("slug", "?")
        if slug in seen:
            issues.append(Issue("error", "poi_duplicate_slug", slug, "slug miesta sa opakuje"))
        seen.add(slug)
        if _bad_coord([p.get("lon"), p.get("lat")]):
            issues.append(Issue("error", "poi_outside_slovakia", slug, f"lat={p.get('lat')}, lon={p.get('lon')}"))
        ele = p.get("elevation_m")
        if ele is not None and not lo <= float(ele) <= hi:
            issues.append(Issue("warn", "poi_elevation_implausible", slug, f"{ele} m mimo {lo}–{hi} m"))

    named = [p for p in pois if p.get("name_sk") and not _bad_coord([p.get("lon"), p.get("lat")])]
    for i, a in enumerate(named):
        for b in named[i + 1 :]:
            if a["name_sk"].strip().lower() != b["name_sk"].strip().lower():
                continue
            d = distance_m(_pt(a["lon"], a["lat"]), _pt(b["lon"], b["lat"]))
            if d <= DUPLICATE_M:
                issues.append(
                    Issue(
                        "warn", "poi_duplicate_nearby", f"{a['slug']}={b['slug']}", f"rovnaký názov, {d:.0f} m od seba"
                    )
                )
    return issues


def check_credits(pois: list[dict]) -> list[Issue]:
    """Zdroj a licencia každého miesta, jeho fotky a príbehovej karty (T5-01, licenčný register)."""
    issues: list[Issue] = []
    for p in pois:
        slug = p.get("slug", "?")
        if not p.get("source") or not p.get("licence"):
            issues.append(
                Issue("error", "poi_without_source_or_licence", slug, f"{p.get('source')}, {p.get('licence')}")
            )
        if p.get("image") and not p.get("image_licence"):
            issues.append(Issue("error", "poi_image_without_licence", slug, p["image"]))
        if p.get("image") and not p.get("image_author"):
            issues.append(Issue("warn", "poi_image_without_author", slug, "Commons autora neuvádza v metadátach"))
        story = p.get("story")
        if story and not (story.get("sources") and story.get("licence") and story.get("author")):
            issues.append(Issue("error", "story_without_source_author_or_licence", slug, "príbehová karta"))
    return issues


def check_peaks(geojson: dict) -> list[Issue]:
    issues: list[Issue] = []
    for f in geojson.get("features", []):
        name = (f.get("properties") or {}).get("name", "?")
        geom = f.get("geometry") or {}
        if geom.get("type") != "Point" or _bad_coord(geom.get("coordinates")):
            issues.append(Issue("error", "peak_invalid_point", name, f"{geom.get('type')} {geom.get('coordinates')}"))
    return issues


def check_export(paths: list[dict], pois: list[dict], peaks: dict | None = None) -> list[Issue]:
    issues = check_paths(paths) + check_pois(pois) + check_credits(pois)
    if peaks is not None:
        issues += check_peaks(peaks)
    return issues


def check_graph(data: dict, profile: str, paths: list[dict] | None = None) -> list[Issue]:
    """Graf ciest jedného profilu (T5-21). S `paths` aj to, že graf siaha k zastávkam našich trás."""
    if not isinstance(data, dict) or GRAPH_KEYS - data.keys() or data["profile"] != profile:
        return [Issue("error", "graph_invalid_header", profile, "chýba pole hlavičky alebo je to graf iného profilu")]
    if not data["edges"] or len(data["nodes"]) % 2 or len(data["edges"]) % 5:
        return [Issue("error", "graph_invalid_shape", profile, "prázdny graf alebo neúplný uzol či úsek")]
    issues: list[Issue] = []
    nodes, edges = decode(data)
    outside = sum(not in_slovakia_bbox(lon, lat) for lon, lat in nodes)
    if outside:
        issues.append(Issue("error", "graph_node_outside_slovakia", profile, f"{outside} uzlov mimo SR"))
    # úsek: existujúce uzly, a < b (každý úsek raz), kladná dĺžka, cena nie je menšia ako čas
    bad = sum(not (0 <= a < b < len(nodes) and m > 0 and 0 <= s <= cost) for a, b, m, s, cost in edges)
    if bad:
        return [*issues, Issue("error", "graph_edge_invalid", profile, f"{bad} úsekov")]
    if len({(a, b) for a, b, *_ in edges}) != len(edges):
        issues.append(Issue("error", "graph_edge_duplicate", profile, "dva úseky medzi tými istými uzlami"))
    # dĺžka úseku nemôže byť kratšia ako priamka medzi jeho uzlami (zaokrúhlenie súradníc a metrov ~3 m)
    short = sum(m + 3 < distance_m(nodes[a], nodes[b]) for a, b, m, *_ in edges)
    if short:
        issues.append(Issue("error", "graph_edge_shorter_than_line", profile, f"{short} úsekov"))
    parent = list(range(len(nodes)))

    def root(n: int) -> int:
        while parent[n] != n:
            parent[n] = parent[parent[n]]
            n = parent[n]
        return n

    for a, b, *_ in edges:
        parent[root(a)] = root(b)
    length = dict.fromkeys(map(root, range(len(nodes))), 0)
    for a, _, m, *_ in edges:
        length[root(a)] += m
    islands = sum(m < ISLAND_M - len(edges) for m in length.values())  # rezerva na zaokrúhlenie dĺžok na metre
    if islands:  # z odtrhnutého kúska siete (alebo uzla bez úseku) by sa web nikam nedostal
        issues.append(Issue("error", "graph_island", profile, f"{islands} častí siete s menej ako {ISLAND_M} m ciest"))
    if paths:
        reach = PROFILES[profile].snap_m[-1]  # do tejto vzdialenosti napája zastávku na sieť aj pipeline
        cells: dict[tuple[int, int], list] = {}
        for node in nodes:
            cells.setdefault((int(node[0] * 10), int(node[1] * 10)), []).append(node)
        for path in paths:
            off = []
            for stop in path.get("stops", []):
                at = _pt(stop["lon"], stop["lat"])
                x, y = int(at[0] * 10), int(at[1] * 10)
                near = (n for i in (x - 1, x, x + 1) for j in (y - 1, y, y + 1) for n in cells.get((i, j), ()))
                if not any(distance_m(at, n) <= reach for n in near):
                    off.append(stop.get("slug"))
            # zastávka ďaleko od ciest (vrchol) ostane aj v pipeline spojená priamkou – len varovanie;
            # trasa, z ktorej graf nedosiahne väčšinu zastávok, v ňom chýba
            where = f"{profile}/{path.get('slug')}"
            if len(off) * 2 > len(path.get("stops", [])):
                issues.append(Issue("error", "graph_path_off_network", where, f"bez uzla do {reach} m: {off}"))
            elif off:
                issues.append(Issue("warn", "graph_stop_off_network", where, f"bez uzla do {reach} m: {off}"))
    return issues


def check_graphs(data_dir: Path, paths: list[dict]) -> list[Issue]:
    """Súbory app/public/data/graph/<profil>.json: každý profil má graf, ten je platný a nie je priveľký."""
    issues: list[Issue] = []
    for profile in PROFILES:
        file = data_dir / "graph" / f"{profile}.json"
        if not file.exists():
            issues.append(Issue("error", "graph_missing", profile, f"chýba {file.name}"))
            continue
        size_mb = file.stat().st_size / 1e6
        if size_mb > GRAPH_MAX_MB:
            issues.append(Issue("error", "graph_too_large", profile, f"{size_mb:.1f} MB > {GRAPH_MAX_MB} MB"))
        issues += check_graph(_load(file), profile, paths)
    return issues


def report(issues: list[Issue]) -> int:
    """Vypíše nálezy, vráti počet chýb (varovania sa nerátajú)."""
    for issue in issues:
        print(issue)
    errors = sum(i.level == "error" for i in issues)
    warns = len(issues) - errors
    print(f"Geokontrola exportu: {errors} chýb, {warns} varovaní")
    return errors


def _load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def main(data_dir: Path = APP_DATA_DIR) -> None:
    peaks_file = data_dir / "peaks.geojson"
    paths = _load(data_dir / "paths.json")
    issues = check_export(
        paths,
        _load(data_dir / "pois.json"),
        _load(peaks_file) if peaks_file.exists() else None,
    )
    issues += check_graphs(data_dir, paths)
    if report(issues):
        sys.exit(1)


if __name__ == "__main__":
    main()

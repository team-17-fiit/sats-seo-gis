-- =============================================================================
-- 014 – varianty trás podľa profilu v dátach webu a v dlaždiciach (T5-13; S5-5)
-- mart_path_pages.variants: pre každý profil (foot, bike, car_fast, car_backroads) dĺžka, čas a čiary úsekov
--   v rovnakom tvare ako `segments` -> app/public/data/paths.json. `segments` ostáva čiarou profilu pešo.
-- mart_tiles, vrstva paths: každý úsek raz za profil, s atribútmi profile, length_km a duration_min (úseku).
--   Profil pešo ide z path_segment (id úseku ako doteraz), ostatné profily z path_variant – trasy sú tak
--   v dlaždiciach aj v DB, kde ešte nebežal nový promote.
-- =============================================================================

CREATE OR REPLACE VIEW marts.mart_path_pages AS
SELECT
    pa.slug, pa.name_sk, pa.name_en, pa.theme, pa.pilot_code, pa.difficulty,
    pa.length_km, pa.colour, pa.mark, pa.summary_sk, pa.summary_en,
    COALESCE(
      json_agg(json_build_object(
          'slug', p.slug, 'name_sk', p.name_sk, 'name_en', p.name_en,
          'category', p.category, 'unesco', p.unesco, 'seq', pp.seq,
          'lat', ST_Y(p.geom), 'lon', ST_X(p.geom))
        ORDER BY pp.seq) FILTER (WHERE p.id IS NOT NULL),
      '[]'::json) AS stops,
    l.code AS licence,
    (SELECT COALESCE(json_agg((ST_AsGeoJSON(ST_Simplify(s.geom, 0.0001), 5)::json) -> 'coordinates' ORDER BY s.seq), '[]'::json)
       FROM canonical.path_segment s WHERE s.path_id = pa.id) AS segments,
    (SELECT COALESCE(json_object_agg(v.profile, v.data
                ORDER BY array_position(ARRAY['foot', 'bike', 'car_fast', 'car_backroads'], v.profile)), '{}'::json)
       FROM (SELECT pv.profile,
                    json_build_object(
                        'length_km', round(sum(pv.length_m) / 1000.0, 1),
                        'duration_min', round(sum(pv.duration_s) / 60.0)::int,
                        'segments', json_agg((ST_AsGeoJSON(ST_Simplify(pv.geom, 0.0001), 5)::json) -> 'coordinates'
                                             ORDER BY pv.seq)) AS data
             FROM canonical.path_variant pv WHERE pv.path_id = pa.id GROUP BY pv.profile) v) AS variants
FROM canonical.path pa
JOIN canonical.licence l ON l.id = pa.licence_id
LEFT JOIN canonical.poi_path pp ON pp.path_id = pa.id AND pp.role = 'stop'
LEFT JOIN canonical.poi p ON p.id = pp.poi_id
GROUP BY pa.id, l.code;

CREATE OR REPLACE VIEW marts.mart_tiles AS
SELECT
    'paths'::text AS layer,
    pa.slug || '-' || s.seq AS feature_id,
    jsonb_strip_nulls(jsonb_build_object(
        'slug', pa.slug, 'name_sk', pa.name_sk, 'name_en', pa.name_en, 'colour', pa.colour, 'theme', pa.theme,
        'profile', 'foot', 'length_km', round(v.length_m / 1000.0, 1), 'duration_min', round(v.duration_s / 60.0)::int)) AS props,
    l.code AS licence,
    NULL::smallint AS tier,
    s.geom::geometry AS geom
FROM canonical.path_segment s
JOIN canonical.path pa ON pa.id = s.path_id
JOIN canonical.licence l ON l.id = s.licence_id
LEFT JOIN canonical.path_variant v ON v.path_id = s.path_id AND v.seq = s.seq AND v.profile = 'foot'
WHERE l.public_ok
UNION ALL
SELECT
    'paths'::text,
    pa.slug || '-' || v.seq || '-' || v.profile,
    jsonb_build_object(
        'slug', pa.slug, 'name_sk', pa.name_sk, 'name_en', pa.name_en, 'colour', pa.colour, 'theme', pa.theme,
        'profile', v.profile, 'length_km', round(v.length_m / 1000.0, 1), 'duration_min', round(v.duration_s / 60.0)::int),
    l.code,
    NULL::smallint,
    v.geom::geometry
FROM canonical.path_variant v
JOIN canonical.path pa ON pa.id = v.path_id
JOIN canonical.licence l ON l.id = v.licence_id
WHERE l.public_ok AND v.profile <> 'foot'
UNION ALL
SELECT
    'pois'::text,
    p.slug,
    jsonb_build_object('slug', p.slug, 'name_sk', p.name_sk, 'name_en', p.name_en,
                       'category', p.category, 'tier', p.tier, 'unesco', p.unesco),
    l.code,
    p.tier,
    p.geom::geometry
FROM canonical.poi p
JOIN canonical.licence l ON l.id = p.licence_id
WHERE l.public_ok AND p.status IN ('approved', 'published');

INSERT INTO canonical.schema_migration (version) VALUES ('014_variant_marts') ON CONFLICT DO NOTHING;

-- =============================================================================
-- 012 – vyhľadávanie miest v API: názov, kategória, kraj (T4-16, kap. 6.1 krok 7 „mart_search“)
-- Názov sa hľadá bez diakritiky a veľkosti písmen („cerveny“ nájde Červený Kameň).
-- Kraj = kraj Natural Earth (canonical.admin_area, level 1), v ktorom miesto leží. Hranice 1:10m sú
-- zjednodušené, preto miesto tesne za hranicou (do 2 km) dostane najbližší kraj; ďalej (v zahraničí) NULL.
-- Materializovaný pohľad: kraj sa počíta raz, nie pri každej požiadavke. Pri prvom `make migrate` sa naplní
-- z aktuálnych dát; po ďalšom načítaní dát ho obnoví pipelines.refresh_marts (make data, make data-fixtures).
-- Názvy krajov SK/EN sú v data/seed/regions.json (číta ich API), DB drží len kódy a hranice.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() nie je IMMUTABLE (závisí od slovníka) – obal s pevným slovníkom sa dá použiť v indexe aj v pohľade
CREATE OR REPLACE FUNCTION canonical.f_unaccent(text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

CREATE MATERIALIZED VIEW IF NOT EXISTS marts.mart_search AS
SELECT
    p.slug, p.name_sk, p.name_en, p.category, p.tier, p.unesco,
    ST_Y(p.geom) AS lat, ST_X(p.geom) AS lon,
    s.code AS source, l.code AS licence,
    ARRAY(SELECT pa.slug FROM canonical.poi_path pp JOIN canonical.path pa ON pa.id = pp.path_id
          WHERE pp.poi_id = p.id ORDER BY pa.slug) AS paths,
    COALESCE(
        (SELECT a.code FROM canonical.admin_area a
          WHERE a.level = 1 AND ST_Intersects(a.geom, p.geom) ORDER BY a.code LIMIT 1),
        (SELECT a.code FROM canonical.admin_area a
          WHERE a.level = 1 AND ST_DWithin(a.geom::geography, p.geom::geography, 2000)
          ORDER BY ST_Distance(a.geom::geography, p.geom::geography) LIMIT 1)
    ) AS region,
    lower(canonical.f_unaccent(p.name_sk || ' ' || COALESCE(p.name_en, ''))) AS search_text,
    p.geom::geography AS geog
FROM canonical.poi p
JOIN canonical.source s ON s.id = p.source_id
JOIN canonical.licence l ON l.id = p.licence_id
WHERE l.public_ok AND p.status IN ('approved', 'published');

CREATE UNIQUE INDEX IF NOT EXISTS mart_search_slug_uix ON marts.mart_search (slug);
CREATE INDEX IF NOT EXISTS mart_search_text_trgm ON marts.mart_search USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS mart_search_region_ix ON marts.mart_search (region);
CREATE INDEX IF NOT EXISTS mart_search_category_ix ON marts.mart_search (category);
CREATE INDEX IF NOT EXISTS mart_search_geog_gix ON marts.mart_search USING gist (geog);

INSERT INTO canonical.schema_migration (version) VALUES ('012_search') ON CONFLICT DO NOTHING;

-- =============================================================================
-- 013 – varianty úsekov našich trás podľa profilu (T5-12, T5-20; S5-5)
-- Každý úsek trasy (medzi dvoma zastávkami) má čiaru, dĺžku a čas pre každý profil:
--   foot           pešo
--   bike           bicykel
--   car_fast       auto po diaľniciach a rýchlostných cestách
--   car_backroads  auto po okreskách (bez diaľnic)
-- Plní pipelines.promote (pipelines/network.py). canonical.path_segment ostáva čiarou profilu pešo.
-- surface: 'osm' = čiara po sieti ciest z OSM (ODbL), 'placeholder' = cesta sa nenašla, priamka.
-- =============================================================================

CREATE TABLE IF NOT EXISTS canonical.path_variant (
    path_id     integer NOT NULL REFERENCES canonical.path(id) ON DELETE CASCADE,
    seq         integer NOT NULL,
    profile     text NOT NULL CHECK (profile IN ('foot', 'bike', 'car_fast', 'car_backroads')),
    surface     text NOT NULL CHECK (surface IN ('osm', 'placeholder')),
    length_m    integer NOT NULL CHECK (length_m > 0),
    duration_s  integer NOT NULL CHECK (duration_s > 0),
    geom        geometry(LineString, 4326) NOT NULL CHECK (ST_IsValid(geom)),
    source_id   smallint NOT NULL REFERENCES canonical.source(id),
    licence_id  smallint NOT NULL REFERENCES canonical.licence(id),
    PRIMARY KEY (path_id, seq, profile)
);
CREATE INDEX IF NOT EXISTS path_variant_geom_gix ON canonical.path_variant USING gist (geom);

INSERT INTO canonical.schema_migration (version) VALUES ('013_path_variant') ON CONFLICT DO NOTHING;

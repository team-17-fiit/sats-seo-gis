// Geometria trasy ako samostatný statický súbor /geo/trasy/<slug>.json (T3-14).
// Predtým išla celá čiara trasy do HTML stránky (props mapy) – až 170 kB HTML, hoci mapa sa
// načíta len po kliknutí. Teraz ju MapLoader stiahne až vtedy (mapa = ostrov, dokumentácia 5.1.2).
// T5-14: pre každý profil trasy (pešo, bicykel, auto) vlastný súbor – prepínač stiahne len zvolený.
import { getPath, getPaths, pathLineFile, pathLineGeoJSON, PROFILES, trailProfiles, type Profile } from '@/lib/paths';

export const dynamic = 'force-static';
export const dynamicParams = false;

type Params = { params: Promise<{ file: string }> };

export function generateStaticParams() {
  return getPaths().flatMap((p) => [
    { file: pathLineFile(p.slug) },
    ...trailProfiles(p).filter((profile) => profile !== 'foot').map((profile) => ({ file: pathLineFile(p.slug, profile) })),
  ]);
}

export async function GET(_request: Request, { params }: Params) {
  const [slug, maybeProfile] = (await params).file.replace(/\.json$/, '').split('.');
  const p = getPath(slug);
  const profile = (maybeProfile ?? 'foot') as Profile;
  if (!p || !PROFILES.includes(profile)) return new Response('Not found', { status: 404 });
  return Response.json(pathLineGeoJSON(p, profile));
}

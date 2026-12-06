// Offline stránka (T4-06, ADR-0002). Service worker (sw/sw.template.js) ju vráti namiesto stránky,
// ktorú sa bez pripojenia nepodarilo stiahnuť – adresa v prehliadači ostane tá pôvodná.
// Je dvojjazyčná (jedna pre SK aj EN), nesmie sa indexovať, nemá canonical a nie je v sitemap;
// SEO audit ju kontroluje ako technickú stránku (rovnako ako 404).
import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Ste offline / You are offline',
  description: 'Stránku sa nepodarilo načítať bez pripojenia na internet. / The page could not be loaded without an internet connection.',
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <>
      <header className="top">
        <h1>Ste offline</h1>
        <p lang="en">You are offline</p>
      </header>
      <main id="main" tabIndex={-1}>
        <p>Túto stránku sa nepodarilo načítať, lebo zariadenie nie je pripojené na internet. Skontrolujte pripojenie a skúste to znova.</p>
        <p lang="en">This page could not be loaded because the device is not connected to the internet. Check your connection and try again.</p>
        <p>Stránky, ktoré ste už otvorili, fungujú aj bez pripojenia.</p>
        <p lang="en">Pages you have already opened also work offline.</p>
        <p>
          {/* "./" = adresa, ktorú návštevník otváral (všetky adresy webu končia lomkou), funguje aj bez JS */}
          <a href="./">
            Skúsiť znova <span lang="en">/ Try again</span>
          </a>
          {' · '}
          <Link href="/" prefetch={false}>Úvodná stránka</Link>
          {' · '}
          <Link href="/en/" prefetch={false} lang="en" hrefLang="en">Home page</Link>
        </p>
      </main>
    </>
  );
}

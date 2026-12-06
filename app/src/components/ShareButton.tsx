'use client';
// Tlačidlo „Zdieľať“ (T4-19, S4-6). Logika je v lib/share.ts (telefón: systémové zdieľanie, počítač: schránka).
//   Stránky trás a miest: <ShareButton url={kanonická adresa} title={názov} texts={shareTexts(locale)} />
//   Itinerár (T4-18):     <ShareButton title={…} texts={…} /> bez `url` -> zdieľa aktuálnu adresu
//                         v čase kliknutia, teda aj s itinerárom, ktorý T4-18 uloží do URL.
import { useEffect, useRef, useState } from 'react';
import { shareLink, type ShareResult } from '@/lib/share';
import type { shareTexts } from '@/lib/i18n';

type Props = { url?: string; title?: string; texts: ReturnType<typeof shareTexts> };

export default function ShareButton({ url, title, texts }: Props) {
  const [result, setResult] = useState<ShareResult | null>(null);
  const [shared, setShared] = useState(url ?? '');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function onClick() {
    const target = url ?? window.location.href;
    setShared(target);
    const r = await shareLink({ url: target, title });
    window.clearTimeout(timer.current);
    setResult(r);
    // potvrdenie o skopírovaní po chvíli zmizne; výzva na ručné skopírovanie ostane
    if (r === 'copied') timer.current = window.setTimeout(() => setResult(null), 4000);
  }

  return (
    <div className="share">
      <button type="button" className="share-btn" onClick={onClick}>
        <svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
          <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
        </svg>
        {texts.button}
      </button>
      {/* role="status" musí byť v DOM od začiatku, inak čítačka obrazovky zmenu neohlási */}
      <p className="share-status" role="status">
        {result === 'copied' ? texts.copied : result === 'failed' ? texts.failed : ''}
      </p>
      {result === 'failed' && (
        <input className="share-url" type="url" readOnly value={shared} aria-label={texts.urlLabel} onFocus={(e) => e.currentTarget.select()} />
      )}
    </div>
  );
}

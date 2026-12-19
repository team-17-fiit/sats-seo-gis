'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Po každej zmene stránky (aj po kliknutí na odkaz, keď Next.js stránku neotvára celú) požiada service
 * worker, aby stránku uložil – inak by sa po vypnutí siete a obnovení ukázala offline stránka (T5-08).
 * SW stránku uloží len raz; ak SW ešte nebeží, nič sa nedeje (stránku uloží pri aktivácii alebo nabudúce).
 */
export default function SavePageOffline() {
  const pathname = usePathname();
  useEffect(() => {
    navigator.serviceWorker?.controller?.postMessage({ type: 'save-page', url: window.location.href });
  }, [pathname]);
  return null;
}

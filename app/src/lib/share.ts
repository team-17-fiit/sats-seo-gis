// Zdieľanie odkazu (T4-19, S4-6). Logika bez Reactu, aby sa dala testovať bez prehliadača.
//   - telefón/tablet (dotyková obrazovka) s Web Share API -> systémové zdieľanie (WhatsApp, Messenger, e-mail …)
//   - inak (počítač) -> skopírovať odkaz do schránky
//   - keď nejde ani jedno (starý prehliadač, zakázaná schránka) -> komponent ukáže odkaz na ručné skopírovanie
// Na počítači Web Share zámerne nepoužívame: vo Windows otvorí systémový dialóg, ktorý ľudia nečakajú,
// kopírovanie odkazu je tam bežnejšie.

export type ShareData = { url: string; title?: string };
export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Časť `navigator` a `window`, ktorú zdieľanie potrebuje (v testoch sa podstrčí náhrada). */
export type ShareEnv = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  writeText?: (text: string) => Promise<void>;
  coarsePointer: boolean;
};

export function browserShareEnv(): ShareEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    share: nav?.share ? (d) => nav.share(d) : undefined,
    canShare: nav?.canShare ? (d) => nav.canShare(d) : undefined,
    writeText: nav?.clipboard?.writeText ? (t) => nav.clipboard.writeText(t) : undefined,
    coarsePointer: typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true,
  };
}

export async function shareLink(data: ShareData, env: ShareEnv = browserShareEnv()): Promise<ShareResult> {
  if (env.coarsePointer && env.share && (env.canShare?.(data) ?? true)) {
    try {
      await env.share(data);
      return 'shared';
    } catch (err) {
      // zavretý dialóg nie je chyba; pri inej chybe (napr. NotAllowedError) skúsime schránku
      if ((err as { name?: string })?.name === 'AbortError') return 'cancelled';
    }
  }
  if (env.writeText) {
    try {
      await env.writeText(data.url);
      return 'copied';
    } catch {
      // schránka zakázaná (povolenia, nezabezpečený http) -> ručné skopírovanie
    }
  }
  return 'failed';
}

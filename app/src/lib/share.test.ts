import { describe, expect, it, vi } from 'vitest';
import { shareLink, type ShareEnv } from './share';
import { shareTexts, T } from './i18n';

const DATA = { url: 'https://example.com/trasy/cesta-marie/', title: 'Cesta Márie' };
const abort = () => Object.assign(new Error('zavreté'), { name: 'AbortError' });

function env(over: Partial<ShareEnv> = {}): ShareEnv {
  return { share: vi.fn(async () => {}), writeText: vi.fn(async () => {}), coarsePointer: true, ...over };
}

describe('shareLink (T4-19)', () => {
  it('telefón: systémové zdieľanie s adresou a názvom, schránka sa nepoužije', async () => {
    const e = env();
    expect(await shareLink(DATA, e)).toBe('shared');
    expect(e.share).toHaveBeenCalledWith(DATA);
    expect(e.writeText).not.toHaveBeenCalled();
  });

  it('počítač (myš): skopíruje adresu, systémové zdieľanie nepoužije', async () => {
    const e = env({ coarsePointer: false });
    expect(await shareLink(DATA, e)).toBe('copied');
    expect(e.writeText).toHaveBeenCalledWith(DATA.url);
    expect(e.share).not.toHaveBeenCalled();
  });

  it('zavretý dialóg zdieľania nie je chyba a nič sa nekopíruje', async () => {
    const e = env({ share: vi.fn(async () => { throw abort(); }) });
    expect(await shareLink(DATA, e)).toBe('cancelled');
    expect(e.writeText).not.toHaveBeenCalled();
  });

  it('zdieľanie zlyhá inak (napr. NotAllowedError) -> skúsi schránku', async () => {
    const e = env({ share: vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); }) });
    expect(await shareLink(DATA, e)).toBe('copied');
  });

  it('canShare odmietne údaje -> schránka', async () => {
    const e = env({ canShare: () => false });
    expect(await shareLink(DATA, e)).toBe('copied');
    expect(e.share).not.toHaveBeenCalled();
  });

  it('telefón bez Web Share API -> schránka', async () => {
    expect(await shareLink(DATA, env({ share: undefined }))).toBe('copied');
  });

  it('bez zdieľania aj schránky, alebo so zakázanou schránkou -> failed (ručné skopírovanie)', async () => {
    expect(await shareLink(DATA, env({ share: undefined, writeText: undefined }))).toBe('failed');
    const denied = env({ coarsePointer: false, writeText: vi.fn(async () => { throw new Error('denied'); }) });
    expect(await shareLink(DATA, denied)).toBe('failed');
  });
});

describe('shareTexts', () => {
  it('texty existujú v oboch jazykoch', () => {
    for (const l of ['sk', 'en'] as const) {
      const t = shareTexts(l);
      expect(Object.values(t).every((v) => v.length > 0)).toBe(true);
      expect(t.button).toBe(T[l].share);
    }
  });
});

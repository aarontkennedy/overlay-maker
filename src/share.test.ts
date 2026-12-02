import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP,
  SHARE_TEXT,
  appUrl,
  copyLink,
  emailLink,
  openShareSheet,
} from './share';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('sharing', () => {
  it('shares the app’s address without anything after it', () => {
    history.replaceState(null, '', '/overlay-maker/?x=1#y');
    expect(appUrl()).toBe(`${location.origin}/overlay-maker/`);
  });

  it('builds an email with the message and address filled in', () => {
    const body = encodeURIComponent(`${SHARE_TEXT} https://example.com/om/`);
    expect(emailLink('https://example.com/om/')).toBe(
      `mailto:?subject=${encodeURIComponent('A tool for video titles and overlays')}&body=${body}`,
    );
  });

  it('opens the share sheet when there is one', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    expect(await openShareSheet('https://example.com/')).toBe(true);
    expect(share).toHaveBeenCalledWith({
      title: APP,
      text: SHARE_TEXT,
      url: 'https://example.com/',
    });
  });

  it('is fine when the share sheet is closed without sharing', async () => {
    const share = vi
      .fn()
      .mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    expect(await openShareSheet()).toBe(true);
  });

  it('reports when there is no share sheet', async () => {
    expect(await openShareSheet()).toBe(false);
  });

  it('copies the link, and says when it can’t', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    expect(await copyLink('https://example.com/')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://example.com/');
    writeText.mockRejectedValue(new Error('denied'));
    expect(await copyLink()).toBe(false);
  });
});

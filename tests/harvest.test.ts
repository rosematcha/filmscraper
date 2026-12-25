import { describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';
import { BrowserSession, RefusedError } from '../src/net/browser.js';
import {
  clampConcurrency,
  decideNextPage,
  harvestFandango,
  MAX_CONCURRENCY,
  readTwice,
  theaterPageUrl,
} from '../src/sources/fandango/harvest.js';

describe('decideNextPage', () => {
  it('keeps paging while pages stay inside the radius', () => {
    expect(decideNextPage(10, 8.61, 15)).toBe('continue');
  });

  it('stops once a page runs past the radius', () => {
    // Page 2 for 78205 spans 9.83–16.15 mi; every later page is further still.
    expect(decideNextPage(10, 16.15, 15)).toBe('past-radius');
  });

  it('stops when a page repeats theaters already seen', () => {
    // Fandango's pager wraps to page 1 rather than ending. Without this the
    // scraper looped the same two pages twelve times per date.
    expect(decideNextPage(0, 8.61, 15)).toBe('exhausted');
  });

  it('treats exhaustion as the stronger signal', () => {
    expect(decideNextPage(0, 99, 15)).toBe('exhausted');
  });

  it('keeps a page that lands exactly on the radius', () => {
    expect(decideNextPage(10, 15, 15)).toBe('continue');
  });
});

describe('readTwice', () => {
  const blank = { warnings: ['no theaters'] };
  const good = { warnings: [] };

  it('reads a good page once', async () => {
    const read = vi.fn(() => Promise.resolve(good));
    expect(await readTwice(read, 0)).toBe(good);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('gives a blank page one more try, and no more', async () => {
    const recovers = vi.fn().mockResolvedValueOnce(blank).mockResolvedValue(good);
    expect(await readTwice(recovers, 0)).toBe(good);

    const stays = vi.fn(() => Promise.resolve(blank));
    expect(await readTwice(stays, 0)).toBe(blank);
    expect(stays).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a page that was refused', async () => {
    const read = vi.fn(() => Promise.reject(new RefusedError('HTTP 403')));
    await expect(readTwice(read, 0)).rejects.toThrow(RefusedError);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('harvestFandango', () => {
  it('gives up on the whole sweep once refused', async () => {
    const session = new BrowserSession();
    vi.spyOn(session, 'newPage').mockResolvedValue({
      goto: () => Promise.resolve({ status: () => 403 }),
      close: () => Promise.resolve(),
    } as unknown as Page);
    const sweep = harvestFandango(session, {
      zip: '78205',
      dates: ['2026-12-25'],
      radiusMiles: 35,
    });
    await expect(sweep).rejects.toThrow(RefusedError);
  });
});

describe('clampConcurrency', () => {
  it('defaults to serial when unset', () => {
    expect(clampConcurrency(undefined)).toBe(1);
    expect(clampConcurrency(Number.NaN)).toBe(1);
  });

  it('keeps a sensible request as-is', () => {
    expect(clampConcurrency(3)).toBe(3);
    expect(clampConcurrency(1)).toBe(1);
  });

  it('refuses to hammer the site', () => {
    expect(clampConcurrency(100)).toBe(MAX_CONCURRENCY);
    expect(clampConcurrency(0)).toBe(1);
    expect(clampConcurrency(-5)).toBe(1);
  });

  it('rounds fractional requests down', () => {
    expect(clampConcurrency(2.9)).toBe(2);
  });
});

describe('theaterPageUrl', () => {
  it('builds a dated direct search from either a path or full URL', () => {
    const expected = 'https://www.fandango.com/amc-rivercenter-aaxyz/theater-page?date=2026-08-12';
    expect(theaterPageUrl('/amc-rivercenter-aaxyz/theater-page', '2026-08-12')).toBe(expected);
    expect(
      theaterPageUrl(
        'https://www.fandango.com/amc-rivercenter-aaxyz/theater-page?date=old',
        '2026-08-12',
      ),
    ).toBe(expected);
  });
});

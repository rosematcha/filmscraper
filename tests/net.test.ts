import type { Page } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserSession, DEFAULT_BROWSER_OPTIONS, RefusedError } from '../src/net/browser.js';
import { fetchWithPolicy } from '../src/net/fetch.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('fetchWithPolicy', () => {
  it('retries transient GET responses', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response('ok'));

    const response = await fetchWithPolicy(
      'https://example.test',
      {},
      {
        fetch: fetcher,
        retryDelayMs: 0,
      },
    );
    expect(await response.text()).toBe('ok');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not retry POST requests', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 }));
    const response = await fetchWithPolicy(
      'https://example.test',
      { method: 'POST' },
      { fetch: fetcher, retryDelayMs: 0 },
    );
    expect(response.status).toBe(503);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('returns a non-retryable response immediately', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('missing', { status: 404 }));
    const response = await fetchWithPolicy('https://example.test', {}, { fetch: fetcher });
    expect(response.status).toBe(404);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not retry a caller-aborted request', async () => {
    const controller = new AbortController();
    controller.abort(new Error('cancelled'));
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('cancelled'));
    await expect(
      fetchWithPolicy(
        'https://example.test',
        { signal: controller.signal },
        { fetch: fetcher, retryDelayMs: 0 },
      ),
    ).rejects.toThrow('cancelled');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('aborts a stalled request at its deadline', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('request aborted'));
        });
      });
    });
    const request = fetchWithPolicy(
      'https://example.test',
      {},
      {
        fetch: fetcher,
        timeoutMs: 10,
        retries: 0,
      },
    );
    await vi.advanceTimersByTimeAsync(10);
    await expect(request).rejects.toBeDefined();
  });
});

describe('BrowserSession.visit', () => {
  const fakePage = (status: number, title = 'Movie times') => {
    const goto = vi.fn(() => Promise.resolve({ status: () => status }));
    return { goto, page: { goto, title: () => Promise.resolve(title) } as unknown as Page };
  };

  it.each([
    [403, 'Access'],
    [429, 'Slow down'],
    [200, 'Just a moment...'],
  ])('asks for nothing more after a refusal (%i, %s)', async (status, title) => {
    const session = new BrowserSession({ ...DEFAULT_BROWSER_OPTIONS, throttleMs: 0 });
    const refused = fakePage(status, title);
    const next = fakePage(200);
    await expect(session.visit(refused.page, 'https://example.test/a')).rejects.toThrow(
      RefusedError,
    );
    await expect(session.visit(next.page, 'https://example.test/b')).rejects.toThrow(RefusedError);
    expect(refused.goto).toHaveBeenCalledTimes(1);
    expect(next.goto).not.toHaveBeenCalled();
  });

  it('drops the retries of a page already loading when another is refused', async () => {
    vi.useFakeTimers();
    const session = new BrowserSession({ ...DEFAULT_BROWSER_OPTIONS, throttleMs: 0 });
    const struggling = fakePage(503);
    const waiting = expect(
      session.visit(struggling.page, 'https://example.test/a'),
    ).rejects.toThrow(RefusedError);
    await expect(session.visit(fakePage(403).page, 'https://example.test/b')).rejects.toThrow(
      RefusedError,
    );
    await vi.runAllTimersAsync();
    await waiting;
    expect(struggling.goto).toHaveBeenCalledTimes(1);
  });

  it('loads an ordinary page', async () => {
    const session = new BrowserSession({ ...DEFAULT_BROWSER_OPTIONS, throttleMs: 0 });
    const { goto, page } = fakePage(200);
    await session.visit(page, 'https://example.test/a');
    expect(goto).toHaveBeenCalledTimes(1);
  });
});

import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
/** Fandango serves the mobile layout to anything that is not a desktop Chrome UA. */
import { BROWSER_USER_AGENT } from './headers.js';

export interface BrowserOptions {
  /** Minimum gap between navigations, in ms. */
  readonly throttleMs: number;
  /** IANA zone the pages should believe they are in. */
  readonly timezone: string;
  readonly headless: boolean;
}

export const DEFAULT_BROWSER_OPTIONS: BrowserOptions = {
  // Spacing between request *starts*. With N pages in flight this caps the
  // rate at roughly one page per interval regardless of concurrency, which is
  // what keeps a month-long run from becoming a burst.
  throttleMs: 1500,
  timezone: 'America/Chicago',
  headless: true,
};

/** The site turned a request away: 403, 429, or a page checking for robots. */
export class RefusedError extends Error {}

const CHALLENGE_TITLE = /just a moment|checking your browser|access denied/i;

export class BrowserSession {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private lastNavigation = 0;
  /** Serializes entry to the throttle so concurrent workers cannot race it. */
  private gate: Promise<void> = Promise.resolve();
  private refusal: RefusedError | null = null;

  constructor(private readonly options: BrowserOptions = DEFAULT_BROWSER_OPTIONS) {}

  async open(): Promise<void> {
    this.browser = await chromium.launch({ headless: this.options.headless });
    this.context = await this.browser.newContext({
      userAgent: BROWSER_USER_AGENT,
      viewport: { width: 1440, height: 1400 },
      locale: 'en-US',
      timezoneId: this.options.timezone,
    });
  }

  async newPage(): Promise<Page> {
    if (!this.context) throw new Error('BrowserSession.open() must be called first');
    return this.context.newPage();
  }

  /**
   * Space out the *start* of each navigation.
   *
   * Only the moment a request is issued is serialized, so several pages may be
   * loading at once while new ones still begin no faster than `throttleMs`
   * apart. Simply comparing timestamps would let concurrent workers all read
   * the same `lastNavigation` and fire together.
   */
  async throttle(): Promise<void> {
    const previous = this.gate;
    let release = (): void => undefined;
    this.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      const wait = this.lastNavigation + this.options.throttleMs - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.lastNavigation = Date.now();
    } finally {
      release();
    }
  }

  /**
   * Load a page when its turn comes.
   *
   * A refusal is final: the site has said no, so nothing else is asked of it
   * for the rest of the session.
   */
  async visit(page: Page, url: string): Promise<void> {
    this.stopIfRefused();
    await this.throttle();
    try {
      await gotoWithRetry(page, url, () => {
        this.stopIfRefused();
      });
    } catch (error) {
      if (error instanceof RefusedError) this.refusal = error;
      throw error;
    }
  }

  /** Throws if the site has turned this session away. */
  stopIfRefused(): void {
    if (this.refusal) throw this.refusal;
  }

  async close(): Promise<void> {
    await this.context?.close();
    await this.browser?.close();
    this.context = null;
    this.browser = null;
  }
}

/**
 * Navigate with retries, backing off when the site struggles.
 *
 * A timeout or a 5xx means slow down rather than give up, so the delay grows
 * with each attempt. A refusal is not tried again.
 */
async function gotoWithRetry(
  page: Page,
  url: string,
  stopIfRefused: () => void,
  attempts = 3,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      stopIfRefused();
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      const status = response?.status() ?? 0;
      if (status === 403 || status === 429 || CHALLENGE_TITLE.test(await page.title())) {
        throw new RefusedError(`refused with HTTP ${status} at ${url}`);
      }
      if (status >= 500) throw new Error(`HTTP ${status} from ${url}`);
      return;
    } catch (error) {
      if (error instanceof RefusedError) throw error;
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
      }
    }
  }
  throw new Error(`failed to load ${url}: ${String(lastError)}`);
}

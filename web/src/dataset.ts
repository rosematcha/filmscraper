import { aggregate, asListed, type AliasConfig } from '@core/core/aggregate.js';
import { filterDataset, isDataset, type Dataset } from '@core/core/dataset.js';
import { unanchoredVenues, type VenueFilter } from '@core/core/filters.js';
import type { Coords } from '@core/core/geo.js';
import { firstDates, isLedger, watchedSince, type Ledger } from '@core/core/ledger.js';
import { fetchWithPolicy } from '@core/net/fetch.js';
import { horizonWarning, laggingTheaters, theaterLagWarning } from '@core/core/pipeline.js';
import { dateRange } from '@core/core/notes.js';
import { detectFrontier, type RunWindow } from '@core/core/run.js';
import { isSpecialEvent } from '@core/core/sections.js';
import type {
  AggregatedMovie,
  IsoDate,
  ScrapeWarning,
  Theater,
  VenueDay,
} from '@core/core/types.js';

import aliasesJson from '../../config/aliases.json';

export type { Dataset, Ledger };

/**
 * Merge overrides, bundled rather than fetched.
 *
 * The file is small, changes with the code, and reading it at runtime would
 * mean another request before the table could render.
 */
export const ALIASES: AliasConfig = {
  merge: aliasesJson.merge,
  split: aliasesJson.split,
  theaterNames: aliasesJson.theaterNames,
  sentinels: aliasesJson.sentinels,
};

async function loadJson(path: string): Promise<unknown> {
  try {
    const response = await fetchWithPolicy(path, { cache: 'no-cache' });
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

/** Fetch the nightly dataset, or null when the site is running without one. */
export async function loadDataset(): Promise<Dataset | null> {
  const body = await loadJson('data/latest.json');
  return isDataset(body) ? body : null;
}

/**
 * Fetch the listing ledger, or null when none has been published yet.
 *
 * The table renders the same without it; only the judgement of what is
 * opening and what merely skipped a day gets sharper with it.
 */
export async function loadLedger(): Promise<Ledger | null> {
  const body = await loadJson('data/ledger.json');
  return isLedger(body) ? body : null;
}

/** Which screenings the page is about. */
export interface Filters {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly miles: number;
  readonly anchor: Coords | null;
  /** Chains whose theaters are left off. */
  readonly hidden: readonly string[];
  /** The one theater being looked at, whatever its chain or distance. */
  readonly theater: string | null;
}

/** All that is listed for one film, whatever the page is narrowed to. */
export interface Run {
  /** Today is one of these when the film was on, even if every showing has started. */
  readonly dates: readonly IsoDate[];
  /** The earliest date it was ever listed for, which the ledger may put before today. */
  readonly first: IsoDate;
  /** The day it opens, when the listings show one. */
  readonly opening: IsoDate | null;
}

/** By film key. */
export type Runs = ReadonlyMap<string, Run>;

export interface Listing {
  /** Films playing on the chosen dates. */
  readonly playing: readonly AggregatedMovie[];
  /** Films on sale only for the week after them. */
  readonly coming: readonly AggregatedMovie[];
  readonly theaters: readonly Theater[];
  readonly window: RunWindow & { readonly currentYear: number };
  readonly runs: Runs;
  /** Keys of the films on today at these theaters, even when every showing has started. */
  readonly onToday: ReadonlySet<string>;
  /** The last date the listings cover. A film that reaches it may well play on. */
  readonly end: IsoDate;
  readonly warnings: readonly ScrapeWarning[];
  /**
   * Venues the anchor could not re-measure, because the scrape that produced
   * the dataset predates stored coordinates. Their distance is still relative
   * to the ZIP, and saying so beats a silently wrong mile count.
   */
  readonly unanchored: readonly string[];
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function theatersOf(days: readonly VenueDay[]): Theater[] {
  return [...new Map(days.map((d) => [d.theater.name, d.theater])).values()].sort(
    (a, b) => a.miles - b.miles || a.name.localeCompare(b.name),
  );
}

/**
 * How far past the window "coming soon" reaches.
 *
 * The dataset covers a month, and every repertory one-nighter in it would
 * bury the fortnight a reader can actually plan around. A week is the same
 * unit the window itself uses.
 */
const LOOKAHEAD_DAYS = 7;

const films = (days: readonly VenueDay[]): AggregatedMovie[] =>
  aggregate(days, theatersOf(days), { aliases: ALIASES, keepYears: false });

/** Today in the market's timezone. */
export function today(): IsoDate {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function venueFilter({ miles, anchor, hidden, theater }: Filters): VenueFilter {
  return {
    radiusMiles: theater === null ? miles : Infinity,
    excludedChains: new Set(theater === null ? hidden : []),
    anchor,
    exemptSources: new Set(),
  };
}

/** A weekly screening comes back after seven days, so a preview has to be closer than that. */
const PREVIEW_DAYS = 6;

/**
 * The day a new film opens: the first of three days in a row, with one preview
 * at most in the days before it.
 *
 * A film on the first day of the listings may have been playing all along, so
 * that day counts only when the ledger was already watching and had not seen
 * the film.
 */
function openingOf(dates: readonly IsoDate[], start: IsoDate, since: IsoDate): IsoDate | null {
  const at = dates.findIndex(
    (d, i) => dates[i + 1] === addDays(d, 1) && dates[i + 2] === addDays(d, 2),
  );
  const opening = dates[at];
  if (opening === undefined || at > 1) return null;
  const preview = dates[0] ?? '';
  if (preview < addDays(opening, -PREVIEW_DAYS)) return null;
  return opening > start || (at === 0 && opening > since) ? opening : null;
}

/** Every film's whole run, which no choice on the page changes. */
export function runsOf(dataset: Dataset, ledger: Ledger | null): Runs {
  const recorded = firstDates(ledger);
  const since = watchedSince(ledger) ?? '9999';
  const year = Number(dataset.from.slice(0, 4));
  return new Map(
    films(asListed(dataset.days)).map((movie) => {
      const { key, dates, isFixture } = movie;
      const [start = ''] = dates;
      const first = recorded.get(key) ?? start;
      const known = first < start ? [first, ...dates] : dates;
      const mayOpen = !isFixture && !isSpecialEvent(movie, year);
      const opening = mayOpen ? openingOf(known, dataset.from, since) : null;
      return [key, { dates, first: known[0] ?? '', opening }];
    }),
  );
}

/**
 * Re-derive the listings in the browser.
 *
 * The dataset ships raw venue-days, so narrowing the distance or the dates is
 * a local recomputation rather than another scrape.
 */
export function listDataset(dataset: Dataset, runs: Runs, filters: Filters): Listing {
  const { from, to, anchor, theater } = filters;
  const posted = filterDataset(dataset, dataset.from, dataset.to, venueFilter(filters)).filter(
    (day) => theater === null || day.theater.name === theater,
  );
  const between = (first: IsoDate, last: IsoDate): VenueDay[] =>
    posted.filter((day) => day.date >= first && day.date <= last);

  const days = between(from, to);
  const dates = dateRange(from, to);
  const movies = films(days);
  const playing = new Set(movies.map((m) => m.key));
  // A film with no showing on these dates may well have its opening on sale
  // for the week after. Anything already playing is left to the main list. The
  // film keeps every later date, or the lookahead would read as its last day.
  const upcoming = films(between(addDays(to, 1), dataset.to)).filter(
    ({ key, isFixture, dates: [first = ''] }) =>
      !playing.has(key) && !isFixture && first <= addDays(to, LOOKAHEAD_DAYS),
  );

  // The scrape's own boundaries still apply: a date the multiplexes had not
  // posted when the job ran is unknown, not empty.
  const horizon = dataset.horizon < from ? from : dataset.horizon > to ? to : dataset.horizon;
  const knownFrom = dataset.knownFrom < from ? from : dataset.knownFrom;
  // A scraper page error stays in the job's log; only the notes on what has
  // not been posted yet are shown here.
  const warnings = [
    horizonWarning(horizon, dates),
    theaterLagWarning(
      laggingTheaters(days, dates, today(), horizon, ALIASES.sentinels),
      ALIASES.theaterNames,
    ),
  ].filter((warning): warning is ScrapeWarning => warning !== null);

  return {
    playing: movies,
    coming: upcoming,
    theaters: theatersOf(posted),
    window: {
      windowDates: dates,
      knownFrom,
      horizon,
      frontier: detectFrontier(
        movies.map((m) => m.dates),
        dates,
        knownFrom,
        horizon,
      ),
      currentYear: Number(from.slice(0, 4)),
    },
    runs,
    onToday: new Set(films(asListed(between(from, addDays(knownFrom, -1)))).map(({ key }) => key)),
    end: dataset.to,
    warnings,
    unanchored: unanchoredVenues(days, anchor),
  };
}

import { markdownTable, movieUrl, renderWarnings, type SortedMovie } from '@core/core/markdown.js';
import {
  dateRange,
  monthDay,
  shortenTheater,
  weekdayAndDate,
  weekdayOrDate,
} from '@core/core/notes.js';
import { MYSTERY_KEY } from '@core/core/mystery.js';
import { classifyRun, MIN_DATES_FOR_RUN } from '@core/core/run.js';
import {
  freeEntry,
  hasOpenCaptions,
  isSpecialEvent,
  openCaptionEntry,
} from '@core/core/sections.js';
import type { AggregatedMovie, IsoDate } from '@core/core/types.js';
import { daysNamed, inOrder, list, venueDetail, type Name } from '@core/core/views.js';
import { ALIASES, type Listing } from './dataset';

/** A film at this many theaters or fewer is easy to miss, so its theaters are named. */
const FEW_THEATERS = 3;

export const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
export const short = (name: string): string => shortenTheater(name, ALIASES.theaterNames);

const rareFormats = (movie: AggregatedMovie): string[] =>
  [...movie.formats.keys()].filter((label) => /\d\dMM/.test(label));

/** One kind of film the list can be narrowed to. A film can be several at once. */
export interface Kind {
  readonly id: string;
  readonly label: string;
  /** Heading over the pasted table, where the label is too short to stand alone. */
  readonly heading?: string;
  /** What there are none of, when there are none. */
  readonly noun: string;
  readonly has: (movie: AggregatedMovie, listing: Listing) => boolean;
  /** Narrows the entry to the screenings that make it this kind. */
  readonly entry?: (movie: AggregatedMovie) => AggregatedMovie;
}

export const EVERYTHING: Kind = {
  id: 'all',
  label: 'Everything',
  noun: 'films',
  has: () => true,
};

export const COMING: Kind = {
  id: 'coming',
  label: 'Coming soon',
  noun: 'films on sale after these dates',
  has: () => true,
};

export const KINDS: readonly Kind[] = [
  EVERYTHING,
  {
    id: 'rare',
    label: 'Rare formats',
    noun: '70MM or 35MM films',
    has: (movie) => rareFormats(movie).length > 0,
  },
  {
    id: 'once',
    label: 'One day only',
    noun: 'one-day films',
    has: ({ key, dates }, { runs }) => {
      const run = runs.get(key);
      const once = run?.dates.length === 1 && run.dates[0] === run.first;
      // Every mystery night has the same key and its own film.
      return dates.length === 1 && (once || key === MYSTERY_KEY);
    },
  },
  {
    id: 'few',
    label: 'A few theaters',
    heading: 'Only a few theaters',
    noun: 'films at a few theaters',
    has: (movie) => movie.theaters.length <= FEW_THEATERS,
  },
  {
    id: 'opens',
    label: 'Opens this week',
    noun: 'films opening',
    has: (movie, listing) => openingIn(movie, listing) !== undefined,
  },
  {
    id: 'events',
    label: 'Special screenings',
    heading: 'Special screenings and events',
    noun: 'special screenings',
    has: (movie, listing) => isSpecialEvent(movie, listing.window.currentYear),
  },
  {
    id: 'foreign',
    label: 'Not in English',
    noun: 'films in other languages',
    has: (movie) => movie.foreign,
  },
  {
    id: 'free',
    label: 'Free',
    heading: 'Free screenings',
    noun: 'free screenings',
    has: (movie) => movie.freeVenues.length > 0,
    entry: freeEntry,
  },
  {
    id: 'open-captions',
    label: 'Open captions',
    noun: 'open caption screenings',
    has: hasOpenCaptions,
    entry: openCaptionEntry,
  },
  COMING,
];

/** One line of the table: the film, where to buy it, and the words in its columns. */
export interface Film extends Pick<SortedMovie, 'movie' | 'url' | 'links'> {
  /** Formats, events and language: the part that is neither when nor where. */
  readonly tags: string;
  readonly when: string;
  readonly where: string;
}

/** The day a film opens, when that is one of the days here. */
const openingIn = ({ key, dates }: AggregatedMovie, { runs }: Listing): IsoDate | undefined =>
  dates.find((d) => d === runs.get(key)?.opening);

function timesOn(movie: AggregatedMovie, date: IsoDate, theater?: string): string[] {
  const at = movie.showings.filter(
    (s) => s.date === date && (theater === undefined || s.theater === theater),
  );
  return inOrder(at.flatMap((s) => s.times));
}

/**
 * A day's name, with times only where they can't be misread: one in all, or on
 * a film's only day, one at each of two theaters.
 */
function withTime(movie: AggregatedMovie, date: IsoDate, name: string): string {
  const all = timesOn(movie, date);
  if (all.length === 1) return `${name} ${all.join()}`;
  const each = movie.theaters.map((theater) => timesOn(movie, date, theater));
  const clear =
    movie.dates.length === 1 && each.length === 2 && each.every((times) => times.length === 1);
  return clear ? `${name} ${list(each.flat())}` : name;
}

/** A run that reaches the last date the listings cover is not known to end there. */
function openEnded(text: string, dates: readonly IsoDate[], end: IsoDate, name: Name): string {
  return dates.includes(end) ? text.replace(` through ${name(end)}`, ' onward') : text;
}

/** The days shown that a film plays, counting today when its showings have already started. */
function daysPlayed({ key, dates }: AggregatedMovie, { window, onToday }: Listing): IsoDate[] {
  const { windowDates, knownFrom } = window;
  if (!dates.some((d) => windowDates.includes(d))) return [];
  return windowDates.filter((d) => dates.includes(d) || (d < knownFrom && onToday.has(key)));
}

/** The days of a longer run, claiming none it is not listed for. */
function runText(movie: AggregatedMovie, listing: Listing, name: Name): string {
  const { dates } = movie;
  const { window, runs, end } = listing;
  const played = daysPlayed(movie, listing);
  if (movie.isFixture || played.length === window.windowDates.length) return 'every day';
  const { shape } = classifyRun(dates, window, { firstDate: runs.get(movie.key)?.first ?? null });
  const closing = shape === 'closing' && played[0] === window.windowDates[0];
  if (closing) return `through ${name(dates.at(-1) ?? '')}`;
  return openEnded(daysNamed(dates, name), dates, end, name);
}

/** How dates are named: one that stands alone, and one of many. */
interface Names {
  readonly day: Name;
  readonly name: Name;
}

function whenText(
  movie: AggregatedMovie,
  listing: Listing,
  opening: IsoDate | undefined,
  { day, name }: Names,
): string {
  const { windowDates, horizon, frontier = horizon } = listing.window;
  const { dates } = movie;
  const timed = (d: IsoDate): string => withTime(movie, d, day(d));
  // On the first day shown it is just playing, and a run known to end has all its days named.
  const ends = (dates.at(-1) ?? '') < frontier;
  if (opening !== undefined && opening !== windowDates[0] && !ends) {
    return [...dates.filter((d) => d < opening).map(timed), `opens ${day(opening)}`].join(', ');
  }
  return dates.length < MIN_DATES_FOR_RUN ? list(dates.map(timed)) : runText(movie, listing, name);
}

function whereText({ theaters }: AggregatedMovie): string {
  return theaters.length <= FEW_THEATERS
    ? list(theaters.map(short))
    : `${String(theaters.length)} theaters`;
}

function tagsText(movie: AggregatedMovie, name: Name): string {
  const some = (label: string, at: readonly string[]): string =>
    at.length < movie.theaters.length && at.length <= FEW_THEATERS
      ? `${label} at ${list(at.map(short))}`
      : label;
  return [
    ...[...movie.formats].map(([label, at]) => some(label, at)),
    ...[...movie.events].map(([label, at]) => {
      const [only = '', ...rest] = movie.eventDates.get(label) ?? [];
      const oneOfMany = rest.length === 0 && movie.dates.length > 1;
      return some(oneOfMany ? `${label} ${name(only)}` : label, at);
    }),
    ...(movie.foreign ? [list(movie.languages) || 'Not in English'] : []),
    ...(movie.freeVenues.length > 0 ? [some('Free', movie.freeVenues)] : []),
  ].join(', ');
}

/** Which heading the table is sorted by, or none for what is easiest to miss first. */
export interface Sort {
  readonly column: number;
  readonly descending: boolean;
}

type Order = (a: Film, b: Film) => number;

const firstDate = ({ movie }: Film): string => movie.dates[0] ?? '';
const byTitle: Order = (a, b) => a.movie.title.localeCompare(b.movie.title);
const byReach: Order = (a, b) =>
  a.movie.theaters.length - b.movie.theaters.length ||
  a.movie.dates.length - b.movie.dates.length ||
  firstDate(a).localeCompare(firstDate(b)) ||
  byTitle(a, b);
const byDate: Order = (a, b) =>
  firstDate(a).localeCompare(firstDate(b)) ||
  a.movie.dates.length - b.movie.dates.length ||
  byTitle(a, b);
const byRarity: Order = (a, b) =>
  Number(rareFormats(b.movie).length > 0) - Number(rareFormats(a.movie).length > 0) ||
  Number(a.movie.isFixture) - Number(b.movie.isFixture) ||
  byReach(a, b);

export const COLUMNS = ['Film', 'When', 'Where'] as const;
const ORDERS: readonly Order[] = [byTitle, byDate, byReach];

/** The films of one kind, worded and in order. */
export function filmsOf(kind: Kind, listing: Listing, sort: Sort | null): Film[] {
  const { windowDates, knownFrom, horizon } = listing.window;
  const inWindow: Name = (date) => weekdayOrDate(date, windowDates);
  const [movies, names]: [readonly AggregatedMovie[], Names] =
    kind === COMING
      ? [listing.coming, { name: monthDay, day: weekdayAndDate }]
      : [listing.playing, { name: inWindow, day: inWindow }];
  const films = movies
    .filter((movie) => kind.has(movie, listing))
    .map((whole): Film => {
      const movie = kind.entry?.(whole) ?? whole;
      const url = (href?: string): string => movieUrl(movie, windowDates, knownFrom, horizon, href);
      // Part of a film's run says nothing about when the film opens.
      const opening = movie === whole ? openingIn(movie, listing) : undefined;
      return {
        movie,
        url: url(),
        links: movie.ticketLinks.map(({ label, href }) => ({ label, url: url(href) })),
        tags: tagsText(movie, names.name),
        when: whenText(movie, listing, opening, names),
        where: whereText(movie),
      };
    });
  if (sort === null) return films.sort(byRarity);
  const order = ORDERS[sort.column] ?? byRarity;
  return films.sort((a, b) => (sort.descending ? order(b, a) : order(a, b)));
}

/** What "Copy markdown" copies: the table as it stands, its columns run together as notes. */
export function toMarkdown(kind: Kind, films: readonly Film[], listing: Listing): string {
  if (films.length === 0) return '';
  const rows = films.map((film) => ({
    ...film,
    notes: upper([film.tags, film.when, film.where].filter(Boolean).join(', ')),
  }));
  const heading = kind === EVERYTHING ? null : (kind.heading ?? kind.label);
  return [markdownTable(heading, rows), renderWarnings(listing)].filter(Boolean).join('\n\n');
}

export interface VenueLine {
  readonly name: string;
  readonly miles: number;
  readonly detail: string;
}

/** Labels too common to be worth a word beside a theater. */
const PLAIN_LABELS = /closed caption|accessibility|no passes/i;

/** Every theater a film plays, nearest first, with its days and times there. */
export function venueLines(movie: AggregatedMovie, listing: Listing): VenueLine[] {
  const { windowDates } = listing.window;
  const dates = movie.dates.some((d) => windowDates.includes(d))
    ? windowDates
    : dateRange(movie.dates[0] ?? '', movie.dates.at(-1) ?? '');
  const day: Name = (d) => weekdayOrDate(d, dates);
  return listing.theaters
    .filter(({ name }) => movie.theaters.includes(name))
    .map(({ name, miles }) => {
      const at = movie.showings.filter((s) => s.theater === name);
      const tags = new Set(at.flatMap((s) => [s.format ?? '', ...s.labels]));
      const [only = '', ...rest] = dates;
      const when =
        rest.length === 0
          ? timesOn(movie, only, name).join(', ')
          : upper(openEnded(venueDetail(movie, name, dates), movie.dates, listing.end, day));
      const words = [...tags].filter((tag) => tag !== '' && !PLAIN_LABELS.test(tag));
      return { name, miles, detail: [when, ...words].filter(Boolean).join(', ') };
    });
}

export interface PrintRun {
  readonly heading: string;
  readonly days: readonly { readonly date: IsoDate; readonly times: string }[];
}

/** Every showing of a rare print, the one case where the times are the news. */
export function printRuns(movie: AggregatedMovie): PrintRun[] {
  return rareFormats(movie).flatMap((format) =>
    (movie.formats.get(format) ?? []).map((theater) => {
      const at = movie.showings.filter((s) => s.format === format && s.theater === theater);
      return {
        heading: `${format} at ${theater}`,
        days: [...new Set(at.map((s) => s.date))].sort().map((date) => ({
          date,
          times: inOrder(at.filter((s) => s.date === date).flatMap((s) => s.times)).join(', '),
        })),
      };
    }),
  );
}

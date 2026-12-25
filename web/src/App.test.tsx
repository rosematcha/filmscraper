import { parseHTML } from 'linkedom';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { monthDay, weekdayAndDate, weekdayName } from '@core/core/notes.js';
import { addDays, listDataset, runsOf, today, type Dataset, type Ledger } from './dataset';
import { Listings } from './App';
import { DEFAULT_MILES, firstChoices } from './choices';
import { COMING, EVERYTHING, filmsOf, KINDS, toMarkdown, venueLines } from './listing';

const START = today();
const day = (n: number): string => addDays(START, n);

/** A month of listings: each film with the days it plays, all at one theater. */
function datasetOf(
  films: Record<string, readonly number[]>,
  times = ['7:00p'],
  started = false,
): Dataset {
  return {
    version: 2,
    generatedAt: new Date().toISOString(),
    zip: '78205',
    from: START,
    to: day(30),
    radiusMiles: 35,
    horizon: day(30),
    // Read in the afternoon, when some of today's showings have started.
    knownFrom: day(1),
    days: Array.from({ length: 31 }, (_, n) => ({
      theater: { name: 'Regal Cielo Vista', href: '/cielo-vista', miles: 9 },
      date: day(n),
      movies: Object.entries(films)
        .filter(([, days]) => days.includes(n))
        .map(([title]) => ({
          title: `${title} (${START.slice(0, 4)})`,
          href: `/${title}`,
          groups: [
            {
              amenities: [],
              isDolby: false,
              variantId: null,
              showtimes: times.map((time) => ({ time, expired: started && n === 0 })),
            },
          ],
        })),
    })),
    warnings: [],
    sources: {},
  };
}

const daily = Array.from({ length: 31 }, (_, n) => n);
const from = (first: number): number[] => daily.filter((n) => n >= first);
const WEEK = { from: START, to: day(6), miles: 15, anchor: null, hidden: [], theater: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The When column of one kind of film, by title. */
function whenOf(id: string, dataset: Dataset, ledger: Ledger | null = null): object {
  const listing = listDataset(dataset, runsOf(dataset, ledger), WEEK);
  const films = KINDS.filter((kind) => kind.id === id).flatMap((k) => filmsOf(k, listing, null));
  return Object.fromEntries(films.map(({ movie, when }) => [movie.title, when]));
}

it('calls the distance "Miles", with no label that presses a button', () => {
  const dataset = datasetOf({ Daily: daily });
  const page = renderToStaticMarkup(<Listings dataset={dataset} ledger={null} />);
  const { document } = parseHTML(page);
  const miles = document.querySelector('output[aria-label="Miles"]');

  expect(miles?.textContent).toBe('15 mi');
  expect(miles?.closest('label')).toBeNull();
});

it('does not call an opening on the last day a one-day film', () => {
  const dataset = datasetOf({
    Daily: daily,
    Opening: from(6),
    Once: [3],
  });

  expect(Object.keys(whenOf('once', dataset))).toEqual(['Once']);
  const mystery = datasetOf({ Daily: daily, 'Mystery Movie': [3, 10] });
  expect(Object.keys(whenOf('once', mystery))).toHaveLength(1);
  expect(whenOf('opens', dataset)).toEqual({ Opening: `opens ${weekdayName(day(6))}` });
});

it('names only days a film is listed for', () => {
  const name = (n: number): string => weekdayName(day(n));
  const dataset = datasetOf({
    Daily: daily,
    Gap: daily.filter((n) => n !== 3),
    Late: [2, 3, 4, 5, 9],
    Scattered: [0, 2, 5],
  });

  expect(whenOf('all', dataset)).toEqual({
    Daily: 'every day',
    Gap: `${name(0)} through ${name(6)} except ${name(3)}`,
    Late: `${name(2)} through ${name(5)}`,
    Scattered: `${name(0)}, ${name(2)}, and ${name(5)}`,
  });
});

it('counts a showing that has started today, and no other day it is not listed for', () => {
  const films = {
    Daily: daily,
    Ends: [0, 1, 2, 3],
    'Tenth Anniversary': [1, 2, 3],
    Soon: [1, 4, 5],
  };
  const dataset = datasetOf(films, ['1:00p'], true);
  const name = (n: number): string => weekdayName(day(n));

  expect(whenOf('all', dataset)).toEqual({
    Daily: 'every day',
    Ends: `through ${name(3)}`,
    'Tenth Anniversary': `${name(1)} through ${name(3)}`,
    Soon: `${name(1)}, ${name(4)}, and ${name(5)}`,
  });
  const only = listDataset(dataset, runsOf(dataset, null), { ...WEEK, to: START });
  const coming = filmsOf(COMING, only, null).map(({ movie, when }) => [movie.title, when]);
  expect(Object.fromEntries(coming)).toMatchObject({
    Ends: `${monthDay(day(1))} through ${monthDay(day(3))}`,
    Soon: `${monthDay(day(1))}, ${monthDay(day(4))}, and ${monthDay(day(5))}`,
  });
});

it('answers for the theaters shown, and gives times only where they are plain', () => {
  const near = datasetOf({ Moved: [0], Pair: [2], Twice: [2, 3] }, ['1:00p'], true);
  const far = datasetOf({ Moved: from(1), Pair: [2], Twice: [2, 3] });
  const theater = { name: 'Regal Northwoods', href: '/northwoods', miles: 13 };
  const days = [...near.days, ...far.days.map((venue) => ({ ...venue, theater }))];
  const dataset = { ...near, days };
  const name = (n: number): string => weekdayName(day(n));
  const only = { ...WEEK, theater: theater.name };
  const narrowed = filmsOf(EVERYTHING, listDataset(dataset, runsOf(dataset, null), only), null);

  expect(narrowed.find(({ movie }) => movie.title === 'Moved')?.when).toBe(
    `${name(1)} through ${name(6)}`,
  );
  expect(whenOf('all', dataset)).toEqual({
    Moved: 'every day',
    Pair: `${name(2)} 1:00p and 7:00p`,
    Twice: `${name(2)} and ${name(3)}`,
  });
});

it('says a film opens on the first of its days in a row, not on a preview', () => {
  const name = (n: number): string => weekdayName(day(n));
  const dataset = datasetOf({
    Daily: daily,
    Preview: [1, ...from(4)],
    Weekend: [1, 2, 3],
    Scattered: [2, 3, 6, 7],
    'Tenth Anniversary': from(4),
    'Year Unknown Marathon': [5, 6],
  });

  expect(whenOf('opens', dataset)).toEqual({
    Preview: `${name(1)} 7:00p, opens ${name(4)}`,
    Weekend: `${name(1)} through ${name(3)}`,
  });
  expect(whenOf('all', dataset)).toMatchObject({
    Scattered: `${name(2)}, ${name(3)}, and ${name(6)}`,
    'Tenth Anniversary': `${name(4)} through ${name(6)}`,
  });
});

it('does not take the end of the lookahead, or of the listings, for the end of a film', () => {
  const dataset = datasetOf({
    Daily: daily,
    Soon: from(12),
    Later: from(14),
    Preview: [8, ...from(11)],
    Twice: [13, 20],
    'Tenth Anniversary': from(13),
  });

  expect(whenOf('coming', dataset)).toEqual({
    Soon: `opens ${weekdayAndDate(day(12))}`,
    Preview: `${weekdayAndDate(day(8))} 7:00p, opens ${weekdayAndDate(day(11))}`,
    Twice: `${weekdayAndDate(day(13))} 7:00p and ${weekdayAndDate(day(20))} 7:00p`,
    'Tenth Anniversary': `${monthDay(day(13))} onward`,
  });
});

it('asks the ledger whether a film was playing before today', () => {
  const dataset = datasetOf({ Daily: daily, Back: from(6), Last: [0], Ends: [0, 1, 2] });
  const { playing } = listDataset(dataset, runsOf(dataset, null), WEEK);
  /** A ledger that first listed every film on one day. */
  const ledger = (first: number): Ledger => ({
    version: 1,
    updatedAt: '',
    since: day(-30),
    films: Object.fromEntries(
      playing.map(({ key, title }) => [
        key,
        { title, firstDate: day(first), lastDate: day(30), firstSeen: START, lastSeen: START },
      ]),
    ),
  });

  expect(whenOf('opens', dataset, ledger(-9))).toEqual({});
  expect(whenOf('once', dataset, ledger(-9))).toEqual({});
  expect(whenOf('all', dataset, ledger(-9))).toMatchObject({
    Ends: `through ${weekdayName(day(2))}`,
  });
  // A preview days before the opening is on record, and the film still opens.
  const soon = datasetOf({ Daily: daily, Back: from(1) });
  expect(whenOf('opens', soon, ledger(-2))).toEqual({ Back: `opens ${weekdayName(day(1))}` });
  // First listed today, by a ledger that was already watching.
  expect(whenOf('opens', dataset, ledger(0))).toMatchObject({ Daily: 'every day' });
});

it('says which day an event is', () => {
  const plain = datasetOf({ Daily: daily });
  const event = { amenities: [{ id: 1171, name: 'Q&A' }], isDolby: false, variantId: null };
  const dataset: Dataset = {
    ...plain,
    days: plain.days.map((venue, n) => ({
      ...venue,
      movies: venue.movies.map((movie) => ({
        ...movie,
        groups: n === 2 ? movie.groups.map((group) => ({ ...group, ...event })) : movie.groups,
      })),
    })),
  };
  const [film] = filmsOf(EVERYTHING, listDataset(dataset, runsOf(dataset, null), WEEK), null);

  expect(film?.tags).toBe(`Q&A ${weekdayName(day(2))}`);
});

it('falls back to the defaults when the saved settings are damaged', () => {
  const dataset = datasetOf({ Daily: daily });
  for (const saved of ['null', '{', '{"hidden":5}', '{"miles":null}']) {
    vi.stubGlobal('localStorage', { getItem: () => saved });
    expect(firstChoices(dataset)).toMatchObject({ miles: DEFAULT_MILES, hidden: [], kind: 'all' });
  }
});

it('lists times in the order they come round', () => {
  const dataset = datasetOf({ Daily: daily }, ['10:15p', '12:30a', '1:00p', '11:00a']);
  const listing = listDataset(dataset, runsOf(dataset, null), { ...WEEK, to: START });
  const [movie] = listing.playing;

  expect(movie && venueLines(movie, listing)[0]?.detail).toBe('11:00a, 1:00p, 10:15p, 12:30a');
});

it('copies the words that are on the page', () => {
  const dataset = datasetOf({ Daily: daily, Opening: from(6) });
  const listing = listDataset(dataset, runsOf(dataset, null), WEEK);
  const page = renderToStaticMarkup(<Listings dataset={dataset} ledger={null} />);
  const { document } = parseHTML(page);
  const rows = [...document.querySelectorAll('.films tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].slice(0, 3).map((cell) => cell.textContent),
  );
  const copied = toMarkdown(EVERYTHING, filmsOf(EVERYTHING, listing, null), listing)
    .split('\n')
    .slice(2)
    .map((line) => {
      const [title, , notes = ''] = line.replace(/^\| | \|$/g, '').split(' | ');
      return [title, ...notes.split(', ')];
    });

  expect(rows).toHaveLength(2);
  expect(copied).toEqual(rows);
});

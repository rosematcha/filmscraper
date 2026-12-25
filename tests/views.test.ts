import { describe, expect, it } from 'vitest';
import { staleLines } from '../src/core/freshness.js';
import { freeEntry } from '../src/core/sections.js';
import { venueDetail } from '../src/core/views.js';
import type { Dataset } from '../src/core/dataset.js';
import type { AggregatedMovie, Showing } from '../src/core/types.js';

const showing = (date: string, theater: string, times: string[]): Showing => ({
  date,
  theater,
  times,
  format: null,
  labels: [],
  admission: 'unknown',
  sourceId: 'fandango',
});

const film = (showings: Showing[]): AggregatedMovie => ({
  key: 'x',
  title: 'X',
  href: '/x',
  theaters: [...new Set(showings.map((s) => s.theater))],
  freeVenues: [],
  freeDates: [],
  dates: [...new Set(showings.map((s) => s.date))].sort(),
  formats: new Map(),
  optional: new Map(),
  optionalDates: new Map(),
  isEvent: false,
  events: new Map(),
  eventDates: new Map(),
  showings,
  isFixture: false,
  sources: ['fandango'],
  languages: [],
  foreign: false,
  releaseYear: 2026,
  mergedHrefs: [],
  ticketLinks: [],
});

const WEEK = ['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'];

describe('projected entries', () => {
  it('keeps only the free screenings in a free entry', () => {
    // The same venue can run a free night and a ticketed one; only the first
    // belongs under "Free screenings".
    const paid = { ...showing('2026-09-09', 'A', ['7:00p']), admission: 'paid' as const };
    const free = { ...showing('2026-09-10', 'A', ['8:00p']), admission: 'free' as const };
    const m = { ...film([paid, free]), freeVenues: ['A'], freeDates: ['2026-09-10'] };
    expect(freeEntry(m).showings.flatMap((s) => s.times)).toEqual(['8:00p']);
  });
});

describe('venueDetail', () => {
  it('lists a short booking date by date with times', () => {
    const m = film([
      showing('2026-09-09', 'A', ['7:00p']),
      showing('2026-09-12', 'A', ['2:00p', '7:00p']),
    ]);
    expect(venueDetail(m, 'A', WEEK)).toBe('Wednesday 7:00p, Saturday 2:00p, 7:00p');
  });

  it('describes a run rather than listing it', () => {
    const daily = film(WEEK.map((d) => showing(d, 'A', ['7:00p'])));
    expect(venueDetail(daily, 'A', WEEK)).toBe('daily');
    const partial = film(WEEK.slice(1).map((d) => showing(d, 'A', ['7:00p'])));
    expect(venueDetail(partial, 'A', WEEK)).toBe('Thursday through Sunday');
    const gapped = film(
      WEEK.filter((d) => d !== '2026-09-11').map((d) => showing(d, 'A', ['7:00p'])),
    );
    expect(venueDetail(gapped, 'A', WEEK)).toBe('Wednesday, Thursday, Saturday, and Sunday');
  });

  it('is empty for a venue the film does not play', () => {
    expect(venueDetail(film([showing('2026-09-09', 'A', ['7:00p'])]), 'B', WEEK)).toBe('');
  });
});

const dataset = (sources: Record<string, string>): Dataset => ({
  version: 2,
  generatedAt: '2026-09-09T01:07:08.768Z',
  zip: '78205',
  from: '2026-09-08',
  to: '2026-10-08',
  radiusMiles: 35,
  horizon: '2026-09-16',
  knownFrom: '2026-09-09',
  days: [],
  warnings: [],
  sources: Object.fromEntries(
    Object.entries(sources).map(([id, updatedAt]) => [
      id,
      { updatedAt, from: '2026-09-08', to: '2026-10-08' },
    ]),
  ),
});

describe('staleLines', () => {
  const now = new Date('2026-09-09T04:00:00Z');

  it('says nothing when everything ran together', () => {
    const d = dataset({ fandango: '2026-09-09T01:07:08.768Z', sapl: '2026-09-09T01:07:08.768Z' });
    expect(staleLines(d, now)).toEqual([]);
  });

  it('names the sources that trail the run, newest first', () => {
    const d = dataset({
      fandango: '2026-09-09T01:07:08.768Z',
      mcnay: '2026-08-24T01:05:22.488Z',
      sapl: '2026-08-24T01:05:22.488Z',
      'slab-arthouse': '2026-08-10T19:05:13.575Z',
    });
    expect(staleLines(d, now)).toEqual([
      'McNay and San Antonio Public Library last updated August 24.',
      'Slab Arthouse last updated August 10.',
    ]);
  });

  it('leaves out a weekly source that is only waiting for its next slot', () => {
    const d = {
      ...dataset({
        'tobin-cinema': '2026-09-08T17:10:00Z',
        sapl: '2026-08-10T19:05:13.575Z',
      }),
      generatedAt: '2026-09-12T18:10:00Z',
    };
    expect(staleLines(d, new Date('2026-09-12T18:20:00Z'))).toEqual([
      'San Antonio Public Library last updated August 10.',
    ]);
  });

  it('does not name a source that is no longer scraped', () => {
    const d = dataset({
      fandango: '2026-09-09T01:07:08.768Z',
      'stars-and-stripes': '2026-08-10T19:05:13.575Z',
    });
    expect(staleLines(d, now)).toEqual([]);
  });

  it('says so when the scheduled runs themselves have stopped', () => {
    const d = dataset({ fandango: '2026-09-09T01:07:08.768Z' });
    expect(staleLines(d, new Date('2026-09-14T12:00:00Z'))).toEqual([
      'Listings last updated September 9.',
    ]);
  });
});

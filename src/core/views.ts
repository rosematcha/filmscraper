import { dateRange, weekdayOrDate } from './notes.js';
import { MIN_DATES_FOR_RUN } from './run.js';
import type { AggregatedMovie, IsoDate, Showing } from './types.js';

const LIST = new Intl.ListFormat('en-US');
export const list = (names: readonly string[]): string => LIST.format(names);

/** Past this many times at one venue, the venue is named without them. */
const NAMED_TIMES = 4;

interface VenueTimes {
  readonly theater: string;
  readonly times: readonly string[];
}

/** Minutes into the evening a time falls: "12:45a" ends a night, it does not start the day. */
function clock(time: string): number {
  const [, hour = '0', minute = '0', half] = /^(\d+):(\d+)([ap])/.exec(time) ?? [];
  const at = ((Number(hour) % 12) + (half === 'p' ? 12 : 0)) * 60 + Number(minute);
  return at < 5 * 60 ? at + 24 * 60 : at;
}

/** Each time once, in the order they come round. */
export function inOrder(times: Iterable<string>): string[] {
  return [...new Set(times)].sort((a, b) => clock(a) - clock(b));
}

/** Times pooled per venue for one date, format variants folded together. */
function venuesOn(showings: readonly Showing[], date: IsoDate): VenueTimes[] {
  const byTheater = new Map<string, Set<string>>();
  for (const showing of showings) {
    if (showing.date !== date) continue;
    const times = byTheater.get(showing.theater) ?? new Set<string>();
    for (const time of showing.times) times.add(time);
    byTheater.set(showing.theater, times);
  }
  return [...byTheater].map(([theater, times]) => ({ theater, times: inOrder(times) }));
}

function timesOf(venue: VenueTimes): string {
  if (venue.times.length === 0) return '';
  if (venue.times.length > NAMED_TIMES) return `${String(venue.times.length)} showings`;
  return venue.times.join(', ');
}

export type Name = (date: IsoDate) => string;

/** A run may skip this many days and still read as a run. */
const MAX_GAP_DAYS = 2;

/** Exactly these days: "Friday through Sunday", "Friday through Thursday except Monday". */
export function daysNamed(dates: readonly IsoDate[], name: Name): string {
  const first = dates[0] ?? '';
  const last = dates.at(-1) ?? '';
  const through = `${name(first)} through ${name(last)}`;
  const missing = dateRange(first, last).filter((d) => !dates.includes(d));
  if (missing.length === 0) return through;
  if (missing.length <= MAX_GAP_DAYS && dates.length > MAX_GAP_DAYS * 2) {
    return `${through} except ${list(missing.map(name))}`;
  }
  const runs: IsoDate[][] = [];
  for (const date of dates) {
    const run = runs.at(-1);
    if (run && dateRange(run.at(-1) ?? '', date).length === 2) run.push(date);
    else runs.push([date]);
  }
  return list(
    runs.flatMap((run) => (run.length < MIN_DATES_FOR_RUN ? run.map(name) : daysNamed(run, name))),
  );
}

/** Below this many dates at a venue, each is named with its times. */
const NAMED_DATES = 3;

/**
 * What a film is doing at one venue across the window: "Wednesday 7:00p,
 * Saturday 2:00p" for a short booking, "daily" or "Wednesday through Sunday"
 * for a run.
 */
export function venueDetail(
  movie: AggregatedMovie,
  theater: string,
  windowDates: readonly IsoDate[],
): string {
  const dates = [
    ...new Set(movie.showings.filter((s) => s.theater === theater).map((s) => s.date)),
  ].sort();
  if (dates.length === 0) return '';
  const day = (d: IsoDate): string => weekdayOrDate(d, windowDates);
  if (dates.length <= NAMED_DATES) {
    return dates
      .map((date) => {
        const [venue] = venuesOn(
          movie.showings.filter((s) => s.theater === theater),
          date,
        );
        const times = venue ? timesOf(venue) : '';
        return times === '' ? day(date) : `${day(date)} ${times}`;
      })
      .join(', ');
  }
  return dates.length === windowDates.length ? 'daily' : daysNamed(dates, day);
}

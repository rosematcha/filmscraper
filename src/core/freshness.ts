import type { Dataset } from './dataset.js';
import { humanList, monthDay } from './notes.js';
import { dueSources } from './schedule.js';

/**
 * Plain names for the source ids the dataset stamps.
 *
 * Kept here rather than read from the source registry because the registry
 * pulls in Playwright, which the site cannot ship.
 */
export const SOURCE_LABELS: Readonly<Record<string, string>> = {
  fandango: 'Fandango',
  'slab-arthouse': 'Slab Arthouse',
  'slab-outdoor': 'Slab outdoor',
  'mission-marquee': 'Mission Marquee',
  'tobin-cinema': 'Tobin Center',
  mcnay: 'McNay',
  'ruby-city': 'Ruby City',
  sapl: 'San Antonio Public Library',
};

const HOUR = 3_600_000;

/** A source that missed its slot counts as behind once its stamp trails the run by this much. */
const STALE_AFTER_MS = 36 * HOUR;

/** Longer than the widest gap between scheduled runs, Saturday to Tuesday noon. */
const RUN_OVERDUE_MS = 96 * HOUR;

/**
 * Which listings are out of date, one line each, and nothing on a normal day.
 *
 * A source that could not be read keeps its old stamp, so it is named with the
 * day it was last updated. One that is only waiting for its weekly slot is not.
 */
export function staleLines(dataset: Dataset, now: Date): string[] {
  const run = Date.parse(dataset.generatedAt);
  const due = dueSources(new Date(run), dataset.sources);
  const behind = new Map<string, string[]>();
  for (const [id, stamp] of Object.entries(dataset.sources)) {
    if (!due.includes(id) || run - Date.parse(stamp.updatedAt) < STALE_AFTER_MS) continue;
    const day = stamp.updatedAt.slice(0, 10);
    behind.set(day, [...(behind.get(day) ?? []), SOURCE_LABELS[id] ?? id]);
  }
  const overdue = now.getTime() - run > RUN_OVERDUE_MS;
  return [
    ...(overdue ? [`Listings last updated ${monthDay(dataset.generatedAt.slice(0, 10))}.`] : []),
    ...[...behind]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([day, names]) => `${humanList(names)} last updated ${monthDay(day)}.`),
  ];
}

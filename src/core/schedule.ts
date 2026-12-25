/**
 * When each source is worth re-scraping.
 *
 * Sources move at very different speeds. Fandango republishes showtimes
 * constantly and sells out screenings during the day; an arthouse calendar
 * changes about once a week. Scraping them all on the same cadence either
 * hammers the calendars for nothing or lets the multiplex data go stale.
 *
 * All times are UTC, matching GitHub's cron. San Antonio is UTC-5 on CDT, so
 * 17:00 UTC is local noon for the months this schedule was tuned for — the slot
 * every calendar source shares, at the head of Fandango's midweek watch; 18:00
 * UTC is the evening slot the weekend scrapes use.
 */

export interface ScheduleRule {
  /** UTC days of the week, 0 = Sunday. */
  readonly days: readonly number[];
  /** UTC hours of the day. */
  readonly hours: readonly number[];
}

export const TUESDAY = 2;
export const WEDNESDAY = 3;
export const THURSDAY = 4;
export const SATURDAY = 6;

/** Inclusive run of hours, so the windows below read as the clock does. */
function hours(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export const SCHEDULES: Readonly<Record<string, readonly ScheduleRule[]>> = {
  // Once on Saturday, when the coming week's grids are up, plus an hourly watch
  // from Tuesday noon to Wednesday noon local — the stretch where showtimes
  // churn and screenings sell out. The overnight hours are skipped: nothing
  // moves between 10pm and 4am.
  //
  //   Tue 17:00–23:00 UTC = Tue noon–6pm CDT
  //   Wed 00:00–02:00 UTC = Tue 7pm–9pm CDT
  //   (Tue 10pm – Wed 4am CDT is dark)
  //   Wed 09:00–17:00 UTC = Wed 4am–noon CDT
  fandango: [
    { days: [SATURDAY], hours: [18] },
    { days: [TUESDAY], hours: hours(17, 23) },
    { days: [WEDNESDAY], hours: [...hours(0, 2), ...hours(9, 17)] },
  ],
  // Wix calendars are published in batches and rarely change mid-week.
  'slab-arthouse': [{ days: [TUESDAY], hours: [17] }],
  'slab-outdoor': [{ days: [TUESDAY], hours: [17] }],
  // Same outdoor season as Slab's Wix calendar; the venue page carries richer copy.
  'mission-marquee': [{ days: [TUESDAY], hours: [17] }],
  // Monthly cinema lineup; the season page changes rarely once published.
  'tobin-cinema': [{ days: [TUESDAY], hours: [17] }],
  // The museum screens a film every month or two; a weekly look is generous.
  mcnay: [{ days: [TUESDAY], hours: [17] }],
  // Two screenings in the museum's history, so weekly is already optimistic.
  'ruby-city': [{ days: [TUESDAY], hours: [17] }],
  // Twice a week: the drive-in posts its week, the library its programme.
  'stars-and-stripes': [
    { days: [TUESDAY], hours: [17] },
    { days: [THURSDAY], hours: [18] },
  ],
  sapl: [
    { days: [TUESDAY], hours: [17] },
    { days: [THURSDAY], hours: [18] },
  ],
};

/** The Fandango slots that rediscover every venue and date, rather than patch what looks incomplete. */
const FULL_SWEEP: readonly ScheduleRule[] = [
  { days: [SATURDAY], hours: [18] },
  { days: [TUESDAY], hours: [17] },
];

/** When a source was last scraped; undefined when it never was. */
export type LastScrape = { readonly updatedAt: string } | undefined;

const HOUR_MS = 3_600_000;

function matches(rule: ScheduleRule, at: Date): boolean {
  return rule.days.includes(at.getUTCDay()) && rule.hours.includes(at.getUTCHours());
}

/**
 * Whether a slot has opened since the last scrape.
 *
 * GitHub starts scheduled runs hours late and drops many of them, so the hour a
 * run starts at says little about the slot it was for. Every rule recurs weekly,
 * so the search back for the latest slot ends within seven days.
 */
function slotOpenedSince(rules: readonly ScheduleRule[], last: LastScrape, at: Date): boolean {
  let slot = Math.floor(at.getTime() / HOUR_MS) * HOUR_MS;
  while (!rules.some((rule) => matches(rule, new Date(slot)))) slot -= HOUR_MS;
  return last === undefined || Date.parse(last.updatedAt) < slot;
}

/**
 * Every UTC slot some source is due, as `day:hour`.
 *
 * The workflow's cron has to cover exactly this set: a slot missing from cron
 * never runs, and a cron slot missing here wakes a runner that exits doing
 * nothing. The parity test compares the two.
 */
export function runSlots(): Set<string> {
  const slots = new Set<string>();
  for (const rules of Object.values(SCHEDULES)) {
    for (const rule of rules) {
      for (const day of rule.days) {
        for (const hour of rule.hours) slots.add(`${String(day)}:${String(hour)}`);
      }
    }
  }
  return slots;
}

/** Source ids with a slot opened since they were last scraped. */
export function dueSources(at: Date, scraped: Readonly<Record<string, LastScrape>>): string[] {
  return Object.entries(SCHEDULES)
    .filter(([id, rules]) => slotOpenedSince(rules, scraped[id], at))
    .map(([id]) => id)
    .sort();
}

/**
 * Whether Fandango owes a full sweep: Saturday's slot, or the first hour of the
 * midweek watch. The rest of that window re-scrapes only the schedules that look
 * incomplete, so it needs a full sweep to start from.
 */
export function owesFullFandangoSweep(at: Date, last: LastScrape): boolean {
  return slotOpenedSince(FULL_SWEEP, last, at);
}

/** Every source, for a manual run. */
export function allSources(): string[] {
  return Object.keys(SCHEDULES).sort();
}

/** A human summary of one source's cadence, for the site's freshness note. */
export function describeSchedule(sourceId: string): string {
  const rules = SCHEDULES[sourceId];
  if (!rules || rules.length === 0) return 'on demand';
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const parts = rules.map((rule) => {
    const when = rule.days.map((d) => names[d] ?? '').join(' and ');
    const times = rule.hours.length === 1 ? 'once' : `${String(rule.hours.length)}×`;
    return `${times} ${when}`;
  });
  return parts.join(', plus ');
}

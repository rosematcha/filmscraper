import { detectAdmission } from '../../core/admission.js';
import type { Source, SourceRequest, SourceResult } from '../source.js';
import { localDate, localTime, toVenueDays, type SimpleScreening } from '../common.js';
import { EMPTY_CALENDAR, filmFromSlabTitle, parseSlabEvents } from './parse.js';
import { browserHeaders } from '../../net/headers.js';
import { fetchWithPolicy } from '../../net/fetch.js';

export interface SlabCalendar {
  readonly id: string;
  readonly label: string;
  readonly calendarUrl: string;
  /** Event pages live under this path, keyed by slug. */
  readonly eventBase: string;
}

export const SLAB_ARTHOUSE: SlabCalendar = {
  id: 'slab-arthouse',
  label: 'Slab Cinema Arthouse',
  calendarUrl: 'https://www.slabcinemaarthouse.com/movie-calendar',
  eventBase: 'https://www.slabcinemaarthouse.com/event-details/',
};

export const SLAB_OUTDOOR: SlabCalendar = {
  id: 'slab-outdoor',
  label: 'Slab Cinema (outdoor)',
  calendarUrl: 'https://www.slabcinema.com/movie-calendar',
  eventBase: 'https://www.slabcinema.com/event-details/',
};

/**
 * Slab's Wix-hosted calendars.
 *
 * One implementation serves both the Blue Star arthouse and the outdoor
 * programme; they differ only in URL and in how much noise their titles carry.
 */
export class SlabSource implements Source {
  readonly id: string;

  constructor(private readonly calendar: SlabCalendar) {
    this.id = calendar.id;
  }

  async harvest(request: SourceRequest): Promise<SourceResult> {
    const first = request.dates[0];
    const last = request.dates.at(-1);
    if (first === undefined || last === undefined) return { days: [], warnings: [] };

    request.onProgress?.({
      message: 'reading calendar',
      step: 1,
      total: request.dates.length,
    });

    let html: string;
    try {
      const response = await fetchWithPolicy(this.calendar.calendarUrl, {
        headers: browserHeaders(),
      });
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
      html = await response.text();
    } catch (error) {
      return {
        days: [],
        complete: false,
        warnings: [
          {
            kind: 'page-error',
            message: `${this.calendar.label} could not be read (${error instanceof Error ? error.message : String(error)}).`,
          },
        ],
      };
    }

    const events = parseSlabEvents(html);
    // Only the outdoor programme has an off season. An empty arthouse calendar is a fault.
    if (events.length === 0 && this.id === SLAB_OUTDOOR.id && EMPTY_CALENDAR.test(html)) {
      return { days: [], warnings: [] };
    }
    if (events.length === 0) {
      return {
        days: [],
        complete: false,
        warnings: [
          {
            kind: 'page-error',
            message: `${this.calendar.label}: the calendar payload contained no readable events.`,
          },
        ],
      };
    }

    const screenings: SimpleScreening[] = [];
    let skipped = 0;
    for (const event of events) {
      const instant = new Date(event.startDate);
      if (Number.isNaN(instant.getTime())) continue;
      const date = localDate(instant, event.timeZone);
      if (date < first || date > last) continue;

      const film = filmFromSlabTitle(event.title);
      if (!film) {
        skipped++;
        continue;
      }
      screenings.push({
        film,
        url: event.slug ? `${this.calendar.eventBase}${event.slug}` : this.calendar.calendarUrl,
        venueName: event.venueName,
        ...(event.coords ? { coords: event.coords } : {}),
        date,
        time: localTime(instant, event.timeZone),
        // The outdoor calendar says "Free Admission" in the title it also
        // packs the sponsor into; the arthouse sells tickets and says so.
        admission: detectAdmission(event.title, event.description),
      });
    }

    const days = await toVenueDays(screenings, request.zip, this.id);
    const warnings =
      skipped > 0
        ? [
            {
              kind: 'skipped-event' as const,
              message: `${this.calendar.label}: skipped ${String(skipped)} event${skipped === 1 ? '' : 's'} that named no specific film.`,
            },
          ]
        : [];
    return { days, warnings };
  }
}

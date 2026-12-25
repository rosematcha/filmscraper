import { useCallback, useEffect, useState } from 'react';
import { chainIds } from '@core/core/chains.js';
import { addDays, today, type Dataset, type Filters } from './dataset';
import { EVERYTHING, type Sort } from './listing';

/** Everything the page can be asked for, and so everything Undo can put back. */
export interface Choices extends Filters {
  /** What the anchor was typed as; empty when distances are from the market's own center. */
  readonly place: string;
  /** Id of the one kind of film being looked at. */
  readonly kind: string;
  readonly sort: Sort | null;
}

export type Change = (label: string, patch: Partial<Choices>) => void;

/** "What is playing" means the city; the dataset reaches farther for when that is asked for. */
export const DEFAULT_MILES = 15;

/** A week spans a full theatrical program change, so it is the useful default. */
const WINDOW_DAYS = 7;

const KEY = 'filmscraper.choices.v1';

type Kept = Pick<Choices, 'miles' | 'hidden' | 'kind' | 'sort'>;

/** Standing preferences. The dates start over with every visit, since last week's are no use. */
function remembered(): Kept {
  const defaults: Kept = { miles: DEFAULT_MILES, hidden: [], kind: EVERYTHING.id, sort: null };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Kept>;
    return {
      miles: saved.miles ?? defaults.miles,
      hidden: chainIds().filter((id) => saved.hidden?.includes(id)),
      kind: saved.kind ?? defaults.kind,
      sort: saved.sort ?? defaults.sort,
    };
  } catch {
    // A private window or a damaged entry: the defaults are a complete answer.
    return defaults;
  }
}

function remember({ miles, hidden, kind, sort }: Choices): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ miles, hidden, kind, sort } satisfies Kept));
  } catch {
    // Nothing to do and nothing worth saying: the session still works.
  }
}

export function firstChoices(dataset: Dataset): Choices {
  const now = today();
  const from = now < dataset.from ? dataset.from : now > dataset.to ? dataset.to : now;
  const end = addDays(from, WINDOW_DAYS - 1);
  return {
    ...remembered(),
    from,
    to: end > dataset.to ? dataset.to : end,
    anchor: null,
    place: '',
    theater: null,
  };
}

interface History {
  readonly now: Choices;
  readonly past: readonly { readonly label: string; readonly before: Choices }[];
  /** Labels taken back so far, latest last. */
  readonly undone: readonly string[];
}

export function useChoices(dataset: Dataset): History & { change: Change; undo: () => void } {
  const [history, setHistory] = useState<History>(() => ({
    now: firstChoices(dataset),
    past: [],
    undone: [],
  }));
  const { now } = history;
  useEffect(() => {
    remember(now);
  }, [now]);

  const change = useCallback<Change>((label, patch) => {
    setHistory((h) => ({
      ...h,
      now: { ...h.now, ...patch },
      past: [...h.past, { label, before: h.now }],
    }));
  }, []);
  const undo = useCallback(() => {
    setHistory((h) => {
      const last = h.past.at(-1);
      if (!last) return h;
      return { now: last.before, past: h.past.slice(0, -1), undone: [...h.undone, last.label] };
    });
  }, []);
  return { ...history, change, undo };
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chainIds, chainLabel } from '@core/core/chains.js';
import { staleLines } from '@core/core/freshness.js';
import { monthDay, weekdayAndDate } from '@core/core/notes.js';
import { DEFAULT_TABLE_IDS } from '@core/core/sections.js';
import { list } from '@core/core/views.js';
import { DEFAULT_MILES, firstChoices, useChoices, type Choices } from './choices';
import {
  listDataset,
  loadDataset,
  loadLedger,
  runsOf,
  type Dataset,
  type Ledger,
  type Listing,
} from './dataset';
import FilmTable from './FilmTable';
import Icon from './Icon';
import { COLUMNS, EVERYTHING, filmsOf, KINDS, short, toMarkdown, type Kind } from './listing';
import Subscribe from './Subscribe';
import Toolbar, { HOME } from './Toolbar';

/**
 * The weekly email is offered on the dev server and nowhere else.
 *
 * Turnstile and the mailer are not configured on the deployed site, so the
 * signup endpoint answers every visitor with "not available right now" — an
 * invitation the site cannot honour. Vite folds this to `false` when it builds,
 * which drops the form from the production bundle rather than merely hiding it.
 * Delete the guard once the keys are set.
 */
const SIGNUP_ENABLED = import.meta.env.DEV;

/** What needs saying about how complete the page is, and nothing on a normal day. */
function noticesFor(dataset: Dataset, listing: Listing, to: string): string {
  const lag = listing.warnings.find((warning) => warning.kind === 'theater-lag');
  return [
    ...(dataset.horizon < to ? [`Full schedules end ${weekdayAndDate(dataset.horizon)}.`] : []),
    ...(lag ? [lag.message] : []),
    ...staleLines(dataset, new Date()),
    ...(listing.unanchored.length > 0
      ? [`Distance to ${list(listing.unanchored)} is from ${HOME}.`]
      : []),
  ].join(' ');
}

function whereabouts({ theater, hidden, miles, anchor, place }: Choices): string {
  if (theater !== null) return `at ${theater}`;
  const shown = chainIds().filter((id) => !hidden.includes(id));
  if (shown.length === 0) return 'with every theater hidden';
  if (shown.length <= 2) return `at ${list(shown.map(chainLabel))}`;
  return `within ${String(miles)} miles of ${anchor ? place : HOME}`;
}

function Empty({
  kind,
  choices,
  onReset,
}: {
  readonly kind: Kind;
  readonly choices: Choices;
  readonly onReset: () => void;
}): React.JSX.Element {
  const { from, to, miles, hidden, theater } = choices;
  const dates = from === to ? `on ${monthDay(from)}` : `${monthDay(from)} to ${monthDay(to)}`;
  const narrowed =
    miles < DEFAULT_MILES || hidden.length > 0 || theater !== null || kind !== EVERYTHING;
  return (
    <div className="rm-empty">
      <span className="rm-empty-msg">
        <Icon name="search" />
        {`No ${kind.noun} ${whereabouts(choices)}, ${dates}.`}
      </span>
      {narrowed && (
        <button className="rm-button rm-button-quiet" type="button" onClick={onReset}>
          Reset filters
        </button>
      )}
    </div>
  );
}

export function Listings({
  dataset,
  ledger,
}: {
  readonly dataset: Dataset;
  readonly ledger: Ledger | null;
}): React.JSX.Element {
  const { now: choices, past, undone, change, undo } = useChoices(dataset);
  const [showing, setShowing] = useState(false);
  const undoButton = useRef<HTMLButtonElement>(null);
  const { from, to, miles, anchor, hidden, theater, sort } = choices;
  const kind = KINDS.find(({ id }) => id === choices.kind) ?? EVERYTHING;

  const runs = useMemo(() => runsOf(dataset, ledger), [dataset, ledger]);
  const listing = useMemo(
    () => listDataset(dataset, runs, { from, to, miles, anchor, hidden, theater }),
    [dataset, runs, from, to, miles, anchor, hidden, theater],
  );
  const films = useMemo(() => filmsOf(kind, listing, sort), [kind, listing, sort]);
  const markdown = useMemo(() => toMarkdown(kind, films, listing), [kind, films, listing]);
  const notices = noticesFor(dataset, listing, to);

  // A row that leaves the page takes its button with it; Undo is what brings it back.
  useEffect(() => {
    const lost = past.length + undone.length > 0 && document.activeElement === document.body;
    if (lost) undoButton.current?.focus({ preventScroll: true });
  }, [past, undone]);

  return (
    <>
      <Toolbar
        dataset={dataset}
        choices={choices}
        change={change}
        undone={undone}
        lastLabel={past.at(-1)?.label}
        undo={undo}
        undoButton={undoButton}
        markdown={markdown}
        showing={showing}
        onShow={() => {
          setShowing(!showing);
        }}
      />
      <main className="rm-wrap">
        {notices !== '' && (
          <p className="notices">
            <Icon name="warning" />
            <span>{notices}</span>
          </p>
        )}
        {showing && markdown !== '' ? (
          <pre tabIndex={0}>{markdown}</pre>
        ) : (
          <div className="rm-shell">
            <nav className="rm-rail" aria-label="Kind of film">
              {KINDS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={id === kind.id || undefined}
                  onClick={() => {
                    if (id !== kind.id) change(label, { kind: id });
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
            {films.length > 0 ? (
              <FilmTable
                films={films}
                listing={listing}
                theater={theater}
                onTheater={(name) => {
                  change(short(name), { theater: theater === name ? null : name });
                  window.scrollTo(0, 0);
                }}
                sort={sort}
                onSort={(column) => {
                  const again = sort?.column === column && !sort.descending;
                  change(`sorting by ${COLUMNS[column] ?? ''}`, {
                    sort: { column, descending: again },
                  });
                }}
              />
            ) : (
              <Empty
                kind={kind}
                choices={choices}
                onReset={() => {
                  change('reset', {
                    miles: Math.max(miles, DEFAULT_MILES),
                    hidden: [],
                    theater: null,
                    kind: EVERYTHING.id,
                  });
                }}
              />
            )}
          </div>
        )}
      </main>
      {/* The trailing space comes and goes so that the same words twice are read out twice. */}
      <output className="rm-sr">
        {undone.length > 0 && `Undid ${undone.at(-1) ?? ''}${undone.length % 2 ? '' : '\u00a0'}`}
      </output>
    </>
  );
}

type Loaded = 'loading' | 'failed' | { readonly dataset: Dataset; readonly ledger: Ledger | null };

const SKELETON_ROWS = 12;

function Waiting({
  failed,
  onRetry,
}: {
  readonly failed: boolean;
  readonly onRetry: () => void;
}): React.JSX.Element {
  return (
    <>
      <header className="rm-header">
        <div className="rm-header-in" />
      </header>
      <main className="rm-wrap" aria-busy={!failed}>
        {failed ? (
          <div className="rm-empty">
            <span className="rm-empty-msg">
              <Icon name="error" />
              Couldn’t load listings.
            </span>
            <button className="rm-button rm-button-quiet" type="button" onClick={onRetry}>
              Retry
            </button>
          </div>
        ) : (
          Array.from({ length: SKELETON_ROWS }, (_, i) => (
            <div key={i} className="rm-skeleton">
              <i />
            </div>
          ))
        )}
      </main>
    </>
  );
}

export default function App(): React.JSX.Element {
  const [loaded, setLoaded] = useState<Loaded>('loading');
  const [showSignup, setShowSignup] = useState(false);

  // The site has no API: it reads whatever the scheduled scrape published and
  // filters that in the browser. The ledger is optional — the table renders
  // without it, it just judges openings less sharply.
  const load = useCallback(() => {
    setLoaded('loading');
    void Promise.all([loadDataset(), loadLedger()])
      .then(([dataset, ledger]) => {
        if (!dataset) throw new Error('no dataset');
        // Listings this build cannot read fail here, beside Retry, rather than
        // as a blank page.
        listDataset(dataset, runsOf(dataset, ledger), firstChoices(dataset));
        setLoaded({ dataset, ledger });
      })
      .catch(() => {
        setLoaded('failed');
      });
  }, []);
  useEffect(load, [load]);

  return (
    <>
      <h1 className="rm-sr">Film listings</h1>
      {typeof loaded === 'string' ? (
        <Waiting failed={loaded === 'failed'} onRetry={load} />
      ) : (
        <Listings {...loaded} />
      )}
      <footer className="rm-wrap">
        <p>
          Maintained by <a href="https://rosematcha.com">Reese Lundquist.</a>
          {SIGNUP_ENABLED && !showSignup && (
            <button
              type="button"
              onClick={() => {
                setShowSignup(true);
              }}
            >
              get this weekly by email
            </button>
          )}
        </p>
        {SIGNUP_ENABLED && showSignup && <Subscribe defaultTables={DEFAULT_TABLE_IDS} />}
      </footer>
    </>
  );
}

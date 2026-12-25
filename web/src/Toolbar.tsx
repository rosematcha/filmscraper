import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { bindSwapButton, type SwapButtonHandle } from '@rosematcha/design/button';
import { bindMenu } from '@rosematcha/design/menu';
import { chainIds, chainLabel, chainOf } from '@core/core/chains.js';
import type { Coords } from '@core/core/geo.js';
import type { IsoDate } from '@core/core/types.js';
import { list } from '@core/core/views.js';
import type { Change, Choices } from './choices';
import type { Dataset } from './dataset';
import { geocodeAnchor } from './geocode';
import Icon from './Icon';
import { short } from './listing';

/** The market the scrape is centered on. Nobody thinks of where they live as five digits. */
export const HOME = 'San Antonio';

const MILES_STEP = 5;
const LOOKUP_DELAY_MS = 600;
/** Below this the bar has no room for the filters beside the dates and Copy. */
const NARROW = '(max-width: 740px)';

function watchNarrow(notify: () => void): () => void {
  const query = matchMedia(NARROW);
  query.addEventListener('change', notify);
  return () => {
    query.removeEventListener('change', notify);
  };
}

const useNarrow = (): boolean =>
  useSyncExternalStore(
    watchNarrow,
    () => matchMedia(NARROW).matches,
    () => false,
  );

function Menu({
  className,
  icon,
  label,
  name,
  on = false,
  children,
}: {
  readonly className: string;
  readonly icon?: React.ReactNode;
  readonly label: string;
  /** What a screen reader calls the button, when its words alone would not say. */
  readonly name?: string;
  readonly on?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current) return;
    const menu = bindMenu(root.current);
    return () => {
      menu.destroy();
    };
  }, []);
  return (
    <div className={`rm-menu ${className}`} ref={root}>
      {/* The library opens and shuts it, so this is only how it starts. */}
      <button type="button" aria-expanded="false" aria-label={name} data-on={on || undefined}>
        {icon}
        <span>{label}</span>
        <Icon name="expand" />
      </button>
      <div className="rm-menu-panel">{children}</div>
    </div>
  );
}

function DateBox({
  label,
  value,
  dataset,
  onPick,
}: {
  readonly label: string;
  readonly value: IsoDate;
  readonly dataset: Dataset;
  readonly onPick: (date: IsoDate) => void;
}): React.JSX.Element {
  const box = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  const [typed, setTyped] = useState<IsoDate>();
  useEffect(() => {
    if (box.current) box.current.value = value;
  }, [value]);
  const settle = (): void => {
    if (box.current) box.current.value = typed ?? value;
    if (typed !== undefined && typed !== value) onPick(typed);
    setTyped(undefined);
    typing.current = false;
  };
  return (
    <label className="rm-date">
      <span>
        {new Date(`${typed ?? value}T12:00:00`).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        })}
      </span>
      {/* Typing "12" passes through "1", a real month, so a typed date waits for
          Enter or for the box to be left. One picked from the calendar does not. */}
      <input
        ref={box}
        type="date"
        aria-label={label}
        min={dataset.from}
        max={dataset.to}
        defaultValue={value}
        onChange={({ target }) => {
          const covered = target.value >= dataset.from && target.value <= dataset.to;
          setTyped(typing.current && covered ? target.value : undefined);
          if (!typing.current && covered && target.value !== value) onPick(target.value);
        }}
        onKeyDown={({ key }) => {
          if (key === 'Enter') settle();
          // Space opens the calendar.
          else typing.current = key !== ' ';
        }}
        onBlur={settle}
        onClick={({ currentTarget }) => {
          typing.current = false;
          try {
            currentTarget.showPicker();
          } catch {
            // Older browsers have no picker to open from here; the box still takes typing.
          }
        }}
      />
    </label>
  );
}

function Place({
  place,
  onFind,
}: {
  readonly place: string;
  readonly onFind: (place: string, anchor: Coords | null) => void;
}): React.JSX.Element {
  const [text, setText] = useState(place);
  const [missing, setMissing] = useState('');

  // The wait keeps a typed address from being looked up once per letter.
  useEffect(() => {
    const query = text.trim();
    if (query === place) return;
    if (query === '') {
      onFind('', null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void geocodeAnchor(query).then((anchor) => {
        if (!live) return;
        if (anchor) onFind(query, anchor);
        else setMissing(query);
      });
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, place, onFind]);

  return (
    <div className="rm-form-field">
      <label className="rm-field-label" htmlFor="place">
        Measure from
      </label>
      <input
        className="rm-input"
        id="place"
        placeholder={HOME}
        autoComplete="off"
        aria-describedby="place-error"
        aria-invalid={missing !== ''}
        value={text}
        onChange={({ target }) => {
          setText(target.value);
          setMissing('');
        }}
      />
      <div className="rm-error-slot" id="place-error" aria-live="polite">
        {missing !== '' && `Couldn’t find ${missing}.`}
      </div>
    </div>
  );
}

function CopyButton({ text }: { readonly text: string }): React.JSX.Element {
  const button = useRef<HTMLButtonElement>(null);
  const swap = useRef<SwapButtonHandle>();
  useEffect(() => {
    if (!button.current) return;
    const bound = bindSwapButton(button.current, { doneLabel: 'Copied', failLabel: 'Copy failed' });
    swap.current = bound;
    return () => {
      bound.destroy();
    };
  }, []);
  return (
    <button
      ref={button}
      className="rm-button copy"
      type="button"
      aria-disabled={text === ''}
      onClick={() => {
        if (text === '') return;
        navigator.clipboard.writeText(text).then(
          () => swap.current?.trigger(),
          () => swap.current?.fail(),
        );
      }}
    >
      <span className="rm-swap">
        <span>Copy markdown</span>
        <span aria-hidden="true">Copied</span>
      </span>
      <span className="rm-swap mark">
        <Icon name="copy" />
        <Icon name="check" />
      </span>
      <span className="rm-sr" role="status" />
    </button>
  );
}

function Distance({
  choices: { miles, place, anchor },
  dataset,
  change,
  undone,
}: ToolbarProps): React.JSX.Element {
  const label = `${String(miles)} mi${anchor ? ` from ${place}` : ''}`;
  const step = (by: number): void => {
    const next = Math.min(dataset.radiusMiles, Math.max(MILES_STEP, miles + by));
    if (next !== miles) change(`${String(next)} mi`, { miles: next, theater: null });
  };
  const onFind = useCallback(
    (found: string, at: Coords | null) => {
      change(`distance from ${found || HOME}`, { place: found, anchor: at, theater: null });
    },
    [change],
  );
  return (
    <Menu
      className="distance"
      icon={<Icon name="location" />}
      label={label}
      name={`Distance, ${label}`}
    >
      <div className="rm-form-field">
        <span className="rm-field-label" id="miles-label">
          Distance
        </span>
        <div className="rm-field rm-stepper" role="group" aria-labelledby="miles-label">
          <button
            type="button"
            aria-label={`${String(MILES_STEP)} fewer miles`}
            aria-disabled={miles <= MILES_STEP}
            onClick={() => {
              step(-MILES_STEP);
            }}
          >
            <Icon name="remove" />
          </button>
          <output aria-label="Miles">{miles} mi</output>
          <button
            type="button"
            aria-label={`${String(MILES_STEP)} more miles`}
            aria-disabled={miles >= dataset.radiusMiles}
            onClick={() => {
              step(MILES_STEP);
            }}
          >
            <Icon name="add" />
          </button>
        </div>
      </div>
      {/* Undo takes back what was typed as well as what it found. */}
      <Place key={undone.length} place={place} onFind={onFind} />
    </Menu>
  );
}

function theatersLabel(hidden: readonly string[], theater: string | null): string {
  if (theater !== null) return short(theater);
  const shown = chainIds().filter((id) => !hidden.includes(id));
  if (hidden.length === 0) return 'All theaters';
  if (shown.length === 0) return 'No theaters';
  if (hidden.length === 1) return `Hiding ${list(hidden.map(chainLabel))}`;
  if (shown.length <= 2) return list(shown.map(chainLabel));
  return `Hiding ${String(hidden.length)} chains`;
}

function Theaters({
  choices: { hidden, theater },
  dataset,
  change,
}: ToolbarProps): React.JSX.Element {
  // Looking at one theater, the list ticks only its chain, and ticking more adds to that.
  const sourceOf = (name: string): string | undefined =>
    dataset.days.find((day) => day.theater.name === name)?.sourceId;
  const unticked =
    theater === null
      ? hidden
      : chainIds().filter((id) => id !== chainOf(theater, sourceOf(theater)));
  const label = theatersLabel(hidden, theater);
  return (
    <Menu className="theaters" label={label} on={theater !== null || hidden.length > 0}>
      <div className="rm-menu-bulk">
        <button
          type="button"
          onClick={() => {
            change('showing every theater', { hidden: [], theater: null });
          }}
        >
          All
        </button>
        <button
          type="button"
          onClick={() => {
            change('hiding every theater', { hidden: chainIds(), theater: null });
          }}
        >
          None
        </button>
      </div>
      {chainIds().map((id) => {
        const ticked = !unticked.includes(id);
        return (
          <label key={id} className="rm-checkbox">
            <input
              type="checkbox"
              checked={ticked}
              onChange={() => {
                change(`${ticked ? 'hiding' : 'showing'} ${chainLabel(id)}`, {
                  hidden: ticked ? [...unticked, id] : unticked.filter((x) => x !== id),
                  theater: null,
                });
              }}
            />
            <Icon name="check" />
            {chainLabel(id)}
          </label>
        );
      })}
    </Menu>
  );
}

interface ToolbarProps {
  readonly dataset: Dataset;
  readonly choices: Choices;
  readonly change: Change;
  /** Labels taken back so far. */
  readonly undone: readonly string[];
}

/** The bar over the table. On a narrow page only the dates and Copy stay pinned. */
export default function Toolbar({
  lastLabel,
  undo,
  undoButton,
  markdown,
  showing,
  onShow,
  ...menus
}: ToolbarProps & {
  /** What Undo would take back, if anything. */
  readonly lastLabel: string | undefined;
  readonly undo: () => void;
  readonly undoButton: React.Ref<HTMLButtonElement>;
  readonly markdown: string;
  readonly showing: boolean;
  readonly onShow: () => void;
}): React.JSX.Element {
  const narrow = useNarrow();
  const { dataset, change } = menus;
  const { from, to } = menus.choices;
  const undoLabel = lastLabel === undefined ? 'Undo' : `Undo ${lastLabel}`;
  const filters = (
    <div className="filters">
      <Distance {...menus} />
      <Theaters {...menus} />
      <button
        ref={undoButton}
        className="rm-button rm-button-quiet rm-button-icon"
        type="button"
        aria-disabled={lastLabel === undefined}
        aria-label={undoLabel}
        title={undoLabel}
        onClick={undo}
      >
        <Icon name="undo" />
      </button>
      <button
        className="rm-button rm-button-quiet show"
        type="button"
        aria-pressed={showing}
        aria-label="Show markdown"
        title="Show markdown"
        onClick={onShow}
      >
        <Icon name="show" />
        <span>Show markdown</span>
      </button>
    </div>
  );
  return (
    <>
      <header className="rm-header">
        <div className="rm-header-in">
          <div className="rm-field rm-dates">
            <Icon name="calendar" />
            <DateBox
              label="From"
              value={from}
              dataset={dataset}
              onPick={(date) => {
                change('dates', { from: date, to: date > to ? date : to });
              }}
            />
            <span>to</span>
            <DateBox
              label="To"
              value={to}
              dataset={dataset}
              onPick={(date) => {
                change('dates', { from: date < from ? date : from, to: date });
              }}
            />
          </div>
          {!narrow && filters}
          <CopyButton text={markdown} />
        </div>
      </header>
      {narrow && <div className="rm-wrap below">{filters}</div>}
    </>
  );
}

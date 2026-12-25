import { useState } from 'react';
import type { AggregatedMovie, IsoDate } from '@core/core/types.js';
import type { Listing } from './dataset';
import Icon from './Icon';
import { COLUMNS, printRuns, upper, venueLines, type Film, type Sort } from './listing';

const dayLabel = (iso: IsoDate): string =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }) +
  ` ${String(Number(iso.slice(8)))}`;

interface DetailProps {
  readonly listing: Listing;
  /** The one theater being looked at, if any. */
  readonly theater: string | null;
  readonly onTheater: (name: string) => void;
}

function Prints({ movie }: { readonly movie: AggregatedMovie }): React.JSX.Element[] {
  return printRuns(movie).map((run) => (
    <section key={run.heading}>
      <h3>{run.heading}</h3>
      <dl className="times">
        {run.days.map((day) => (
          <div key={day.date}>
            <dt>{dayLabel(day.date)}</dt>
            <dd>{day.times}</dd>
          </div>
        ))}
      </dl>
    </section>
  ));
}

function Detail({
  film,
  listing,
  theater,
  onTheater,
}: DetailProps & { readonly film: Film }): React.JSX.Element {
  const links = film.links.length > 0 ? film.links : [{ label: 'Showtimes', url: film.url }];
  return (
    <div className="detail">
      <p className="links">
        {links.map((link) => (
          <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
            {link.label}
          </a>
        ))}
      </p>
      <Prints movie={film.movie} />
      <ul className="venues">
        {venueLines(film.movie, listing).map(({ name, miles, detail }) => (
          <li key={name}>
            <button
              type="button"
              title={theater === name ? 'Every theater' : `Only ${name}`}
              onClick={() => {
                onTheater(name);
              }}
            >
              {name}
            </button>
            <span className="miles">{miles.toFixed(miles < 10 ? 1 : 0)} mi</span>
            <span className="when">{detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FilmRow({ film, ...detail }: DetailProps & { readonly film: Film }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <tbody className={open ? 'on' : undefined}>
      <tr
        onClick={(event) => {
          // Dragging across a title to copy it is not a click on the row.
          const pressed = (event.target as Element).closest('button') !== null;
          if (pressed || getSelection()?.isCollapsed !== false) setOpen(!open);
        }}
      >
        <td>
          <div className="film">{film.movie.title}</div>
          {film.tags !== '' && <div className="tags">{film.tags}</div>}
        </td>
        <td>{upper(film.when)}</td>
        <td>{film.where}</td>
        <td>
          <button
            type="button"
            className="rm-row-toggle"
            aria-expanded={open}
            aria-label={`Theaters, ${film.movie.title}`}
          >
            <Icon name="expand" />
          </button>
        </td>
      </tr>
      {open && (
        <tr className="rm-detail">
          <td colSpan={4}>
            <Detail film={film} {...detail} />
          </td>
        </tr>
      )}
    </tbody>
  );
}

/** One row per film. Pressing a row opens its theaters and times under it. */
export default function FilmTable({
  films,
  sort,
  onSort,
  ...detail
}: DetailProps & {
  readonly films: readonly Film[];
  readonly sort: Sort | null;
  readonly onSort: (column: number) => void;
}): React.JSX.Element {
  const direction = sort?.descending === true ? 'descending' : 'ascending';
  return (
    <table className="rm-table films">
      <thead>
        <tr>
          {COLUMNS.map((name, column) => (
            <th key={name} scope="col" aria-sort={sort?.column === column ? direction : undefined}>
              <button
                type="button"
                onClick={() => {
                  onSort(column);
                }}
              >
                {name}
                <Icon name="expand" />
              </button>
            </th>
          ))}
          <th>
            <span className="rm-sr">Theaters</span>
          </th>
        </tr>
      </thead>
      {films.map((film) => (
        <FilmRow key={film.movie.key} film={film} {...detail} />
      ))}
    </table>
  );
}

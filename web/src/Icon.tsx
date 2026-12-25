import { ICON_PATHS, type IconName } from '@rosematcha/design/icons';

/** The library's icon as a bare svg, since its styles reach for the svg itself. */
export default function Icon({ name }: { readonly name: IconName }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.325"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

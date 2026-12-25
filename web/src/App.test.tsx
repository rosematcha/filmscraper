import { parseHTML } from 'linkedom';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import App from './App';

it('ties the word "Miles" to the number, not to the minus button', () => {
  const { document } = parseHTML(renderToStaticMarkup(<App />));
  const miles = [...document.querySelectorAll('label')].find((l) =>
    l.textContent.startsWith('Miles'),
  );

  // Without `for`, a label presses the first control inside it.
  const target = document.getElementById(miles?.getAttribute('for') ?? '');
  expect(target?.getAttribute('type')).toBe('number');
});

import type { ReactElement } from 'react';

import { GelSegmented } from './GelSegmented';

// The web build renders through react-native-web: here too, to see the HTML it gets.
jest.mock('react-native', () => jest.requireActual('react-native-web'));
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
}));

// The app has no types of react-dom: only this function of it is needed.
const { renderToStaticMarkup } = jest.requireActual<{
  renderToStaticMarkup: (element: ReactElement) => string;
}>('react-dom/server');

const OPTIONS = [
  { value: 'map', label: 'Mapa' },
  { value: 'list', label: 'Llista' },
] as const;

/** The opening tag of the option with this label. */
const optionTag = (html: string, label: string) =>
  html.match(new RegExp(`<[^>]*aria-label="${label}"[^>]*>`))?.[0] ?? '';

describe('GelSegmented on the web (react-native-web)', () => {
  it('TG-361 says which radio option is checked with aria-checked (WCAG 4.1.2)', () => {
    const html = renderToStaticMarkup(
      <GelSegmented
        options={OPTIONS}
        value="list"
        onChange={jest.fn()}
        accessibilityLabel="Mostra"
        kind="choice"
      />,
    );

    expect(optionTag(html, 'Llista')).toContain('aria-checked="true"');
    expect(optionTag(html, 'Mapa')).toContain('aria-checked="false"');
  });

  it('TG-361 says nothing about being checked on tabs', () => {
    const html = renderToStaticMarkup(
      <GelSegmented
        options={OPTIONS}
        value="list"
        onChange={jest.fn()}
        accessibilityLabel="Vista"
      />,
    );

    expect(optionTag(html, 'Llista')).not.toBe('');
    expect(html).not.toContain('aria-checked');
  });
});

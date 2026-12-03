import type { ReactElement } from 'react';

import { GelIconButton } from './GelIconButton';

// The web build renders through react-native-web: here too, to see the HTML it gets.
jest.mock('react-native', () => jest.requireActual('react-native-web'));
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: () => null,
}));

// The app has no types of react-dom: only this function of it is needed.
const { renderToStaticMarkup } = jest.requireActual<{
  renderToStaticMarkup: (element: ReactElement) => string;
}>('react-dom/server');

describe('GelIconButton on the web (react-native-web)', () => {
  it('says whether what it opens is open with aria-expanded (WCAG 4.1.2)', () => {
    const open = renderToStaticMarkup(
      <GelIconButton label="Més accions" icon={null} onPress={jest.fn()} expanded />,
    );
    const closed = renderToStaticMarkup(
      <GelIconButton label="Més accions" icon={null} onPress={jest.fn()} expanded={false} />,
    );

    expect(open).toContain('aria-expanded="true"');
    expect(closed).toContain('aria-expanded="false"');
  });

  it('without expanded, says nothing about being open', () => {
    const html = renderToStaticMarkup(
      <GelIconButton label="Més accions" icon={null} onPress={jest.fn()} />,
    );

    expect(html).toContain('aria-label="Més accions"');
    expect(html).not.toContain('aria-expanded');
  });
});

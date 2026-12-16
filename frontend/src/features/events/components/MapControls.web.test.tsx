import type { ReactElement, ReactNode } from 'react';

import { MapControls } from './MapControls';

jest.mock('react-native', () => jest.requireActual('react-native-web'));
jest.mock('phosphor-react-native', () => ({ CaretDown: () => null, CaretUp: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('../../../shared/ui', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual('react-native-web');
  return {
    GelChip: () => null,
    GelSegmented: () => null,
    GlassPanel: ({ children }: { children: ReactNode }) => createElement(View, null, children),
    QuietButton: () => null,
  };
});

const { renderToStaticMarkup } = jest.requireActual<{
  renderToStaticMarkup: (element: ReactElement) => string;
}>('react-dom/server');

describe('MapControls on the web', () => {
  it('exposes the collapsed filter disclosure state to assistive technology (TG-867)', () => {
    const html = renderToStaticMarkup(
      <MapControls
        {...{
          categories: [],
          onCategoryToggle: jest.fn(),
          range: 30,
          onRangeChange: jest.fn(),
          nearOn: false,
          onNearChange: jest.fn(),
          onUseLocation: jest.fn(),
          locationStatus: 'idle',
          nearDisabled: false,
          favoritesOnly: false,
          onFavoritesChange: jest.fn(),
          favoritesDisabled: false,
        }}
        filter="all"
        onFilterChange={jest.fn()}
      />,
    );

    expect(html).toContain('aria-label="Filtres"');
    expect(html).toContain('aria-expanded="false"');
  });
});

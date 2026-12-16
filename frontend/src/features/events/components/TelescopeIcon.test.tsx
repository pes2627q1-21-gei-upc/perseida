import { render, screen } from '@testing-library/react-native';

import { TelescopeIcon } from './TelescopeIcon';

// TG-970: the icon is decorative (the button carries the name), so it is hidden from assistive
// technology instead of passing `accessible={false}` to the <Svg>, which on web leaks to the DOM.
describe('TelescopeIcon', () => {
  let errorSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('does not pass the accessible prop to the svg', async () => {
    await render(<TelescopeIcon size={24} color="#fff" />);

    const svg = screen.root!;
    expect(svg.props).not.toHaveProperty('accessible');
  });

  it('is hidden from assistive technology', async () => {
    await render(<TelescopeIcon size={24} color="#fff" />);

    const svg = screen.root!;
    expect(svg.props['aria-hidden']).toBe(true);
    expect(svg.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('renders without any React console error or warning', async () => {
    await render(<TelescopeIcon size={24} color="#fff" />);

    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

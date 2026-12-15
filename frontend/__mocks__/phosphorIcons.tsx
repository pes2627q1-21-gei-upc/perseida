import { screen } from '@testing-library/react-native';
import { createElement, type FunctionComponent } from 'react';
import { View } from 'react-native';

type IconProps = Record<string, unknown>;

/**
 * Stand-in for `phosphor-react-native` (use it in the factory of `jest.mock`): every icon is a
 * plain view with the testID `icon-<Name>` that keeps the props it is given (size, weight, color).
 */
export function mockPhosphor() {
  const actual = jest.requireActual<Record<string | symbol, unknown>>('phosphor-react-native');
  // One component per icon name: a new one on each access would remount it on every render.
  const icons = new Map<string, FunctionComponent<IconProps>>();
  return new Proxy(actual, {
    get(target, name) {
      if (typeof name === 'string' && /^[A-Z]/.test(name)) {
        let Icon = icons.get(name);
        if (!Icon) {
          const Named: FunctionComponent<IconProps> = (props) =>
            createElement(View, { ...props, testID: `icon-${name}` });
          Named.displayName = name;
          Icon = Named;
          icons.set(name, Icon);
        }
        return Icon;
      }
      return target[name];
    },
  });
}

/** The props the icon `name` was drawn with (even when hidden from screen readers). */
export function iconProps(name: string): IconProps {
  return screen.getByTestId(`icon-${name}`, { includeHiddenElements: true }).props as IconProps;
}

/** The weight of the icon `name`: phosphor draws `regular` when none is given. */
export function weightOf(name: string): unknown {
  return iconProps(name).weight ?? 'regular';
}

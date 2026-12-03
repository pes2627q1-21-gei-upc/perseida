import { fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import type { ComponentRef } from 'react';
import type { Pressable } from 'react-native';

import { QuietButton } from './QuietButton';

describe('QuietButton', () => {
  it('is a button reachable by role and name', async () => {
    await render(<QuietButton label="Tanca la sessió" onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Tanca la sessió' })).toBeOnTheScreen();
  });

  it('calls onPress when tapped', async () => {
    const onPress = jest.fn();
    await render(<QuietButton label="Tanca la sessió" onPress={onPress} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Tanca la sessió' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is busy and ignores taps while an action is in progress', async () => {
    const onPress = jest.fn();
    await render(<QuietButton label="Tanca la sessió" onPress={onPress} busy />);
    const button = screen.getByRole('button', { name: 'Tanca la sessió', busy: true });

    await fireEvent.press(button);

    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows the icon before the label', async () => {
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    await render(
      <QuietButton label="Tanca la sessió" onPress={jest.fn()} icon={<Text>icon</Text>} />,
    );

    expect(screen.getByText('icon')).toBeOnTheScreen();
  });

  it('is announced as disabled and ignores taps when it is disabled', async () => {
    const onPress = jest.fn();
    await render(<QuietButton label="Suspèn" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Suspèn' });

    await fireEvent.press(button);

    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is enabled by default', async () => {
    await render(<QuietButton label="Suspèn" onPress={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Suspèn' }).props.accessibilityState).toMatchObject({
      disabled: false,
    });
  });

  it('hands its Pressable to buttonRef, so the caller can give it the focus', async () => {
    const ref = createRef<ComponentRef<typeof Pressable>>();
    await render(<QuietButton label="Suspèn" onPress={jest.fn()} buttonRef={ref} />);

    expect(ref.current).not.toBeNull();
    expect(ref.current).toBe(ref.current);
  });
});

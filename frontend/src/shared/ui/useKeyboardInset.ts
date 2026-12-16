import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';

/**
 * How much of the bottom of the window the Android keyboard covers, in dp.
 *
 * The window is edge to edge, so `adjustResize` no longer shrinks the layout and the keyboard is
 * drawn over the content. `KeyboardAvoidingView` cannot stand in: it reads its own `y` relative
 * to its parent, so under a bar it leaves the composer behind the keyboard (measured on a Pixel
 * 10 Pro: 160 dp of padding where 360 dp were needed). The overlap of the keyboard with the
 * window does not depend on where the view is. iOS keeps `KeyboardAvoidingView`; here it is 0.
 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (event) =>
      setInset(Math.max(0, Dimensions.get('window').height - event.endCoordinates.screenY)),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => setInset(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return inset;
}

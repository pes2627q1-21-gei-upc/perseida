import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';

import { useBrowserLeaveGuard } from '../../../shared/navigation/useBrowserLeaveGuard';

interface NavigationLike {
  addListener: (
    event: 'beforeRemove',
    listener: (event: { preventDefault: () => void }) => void,
  ) => () => void;
}

/** Confirms draft discard across the visible back control, native back, and browser history. */
export function useOutingLeaveGuard(changed: boolean, onLeave: () => void, onDiscard: () => void) {
  const navigation = useNavigation() as unknown as NavigationLike;
  const [dialogVisible, setDialogVisible] = useState(false);
  const allowNextRemoval = useRef(false);
  const latest = useRef({ changed, onLeave });
  useEffect(() => {
    latest.current = { changed, onLeave };
  }, [changed, onLeave]);

  const askToLeave = useCallback(() => {
    if (latest.current.changed) setDialogVisible(true);
    else latest.current.onLeave();
  }, []);
  const releaseBrowserBack = useBrowserLeaveGuard(changed, askToLeave);

  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (allowNextRemoval.current) {
          allowNextRemoval.current = false;
          return;
        }
        if (!latest.current.changed) return;
        event.preventDefault();
        setDialogVisible(true);
      }),
    [navigation],
  );

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!latest.current.changed) return false;
        setDialogVisible(true);
        return true;
      });
      return () => subscription.remove();
    }, []),
  );

  const cancel = useCallback(() => setDialogVisible(false), []);
  const confirm = useCallback(() => {
    setDialogVisible(false);
    onDiscard();
    allowNextRemoval.current = true;
    releaseBrowserBack(() => latest.current.onLeave());
  }, [onDiscard, releaseBrowserBack]);
  const leaveAfterSave = useCallback(
    (then?: () => void) => {
      allowNextRemoval.current = true;
      releaseBrowserBack(() => (then ?? latest.current.onLeave)());
    },
    [releaseBrowserBack],
  );

  return { dialogVisible, askToLeave, cancel, confirm, leaveAfterSave };
}

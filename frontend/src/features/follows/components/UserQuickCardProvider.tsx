import { useRouter } from 'expo-router';
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { type QuickCardUser, UserQuickCard } from './UserQuickCard';

/** The element that opened the card: it gets the focus back when the card closes. */
export type QuickCardOrigin = RefObject<ComponentRef<typeof View> | null>;

interface QuickCardApi {
  /**
   * Opens the quick card of a user over the screen; one card at a time. `origin` is the element
   * that opened it, to give it the focus back on close.
   */
  openUserCard: (user: QuickCardUser, origin?: QuickCardOrigin) => void;
}

// What a name gets outside the provider, until the router tells it where to go.
const QuickCardContext = createContext<QuickCardApi | null>(null);

/**
 * Holds the quick card of a user (TG-62) once for the whole app, so any name can open it with
 * `useUserQuickCard()` without every screen mounting its own card.
 *
 * The context only holds the function to open the card: opening and closing change the state of
 * the provider, not the value it gives, so the screens that read it do not render again.
 */
export function UserQuickCardProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<QuickCardUser | null>(null);
  const origin = useRef<QuickCardOrigin | undefined>(undefined);

  const openUserCard = useCallback((next: QuickCardUser, from?: QuickCardOrigin) => {
    origin.current = from;
    setUser(next);
  }, []);
  const close = useCallback(() => {
    setUser(null);
    const element = origin.current?.current;
    origin.current = undefined;
    if (element) moveFocusTo(element);
  }, []);
  const api = useMemo(() => ({ openUserCard }), [openUserCard]);

  return (
    <QuickCardContext.Provider value={api}>
      {children}
      <UserQuickCard user={user} onClose={close} />
    </QuickCardContext.Provider>
  );
}

/**
 * Outside the provider (a screen on its own) there is no card to open, so a name takes to the
 * public profile of the user instead of doing nothing.
 */
export function useUserQuickCard(): QuickCardApi {
  const api = useContext(QuickCardContext);
  const router = useRouter();
  const fallback = useMemo<QuickCardApi>(
    () => ({
      openUserCard: (user) => router.navigate({ pathname: '/users/[id]', params: { id: user.id } }),
    }),
    [router],
  );
  return api ?? fallback;
}

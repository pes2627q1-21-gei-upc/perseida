import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';

import { type QuickCardUser, UserQuickCard } from './UserQuickCard';

interface QuickCardApi {
  /** Opens the quick card of a user over the screen; one card at a time. */
  openUserCard: (user: QuickCardUser) => void;
}

// Outside the provider (a screen on its own) a name has no card to open: it does nothing.
const NO_CARD: QuickCardApi = { openUserCard: () => undefined };
const QuickCardContext = createContext<QuickCardApi>(NO_CARD);

/**
 * Holds the quick card of a user (TG-62) once for the whole app, so any name can open it with
 * `useUserQuickCard()` without every screen mounting its own card.
 */
export function UserQuickCardProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<QuickCardUser | null>(null);
  const close = useCallback(() => setUser(null), []);
  // The function is the same on every render (`setUser`), so what a screen does with it never changes.
  const openUserCard = useCallback((next: QuickCardUser) => setUser(next), []);

  return (
    <QuickCardContext.Provider value={{ openUserCard }}>
      {children}
      <UserQuickCard user={user} onClose={close} />
    </QuickCardContext.Provider>
  );
}

export function useUserQuickCard(): QuickCardApi {
  return useContext(QuickCardContext);
}

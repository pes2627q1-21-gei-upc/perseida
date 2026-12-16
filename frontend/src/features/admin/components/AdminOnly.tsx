import type { ReactNode } from 'react';

import { useCurrentUser } from '../../auth/hooks/useCurrentUser';
import { NoAccessScreen } from './NoAccessScreen';

/**
 * Pages only for administrators (TG-78): the panel lets moderators in, but not here. Anyone
 * else who reaches the address by hand sees «Sense accés». Draws nothing until the user is
 * known. The server is the one that really decides (ADR-0024); this is only presentation.
 */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { data: user } = useCurrentUser();

  if (!user) return null;
  return user.role === 'admin' ? children : <NoAccessScreen />;
}

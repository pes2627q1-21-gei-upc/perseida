import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import { useDeviceLocation } from '../../shared/location/useDeviceLocation';
import type { EventCategory, SearchRange } from './api/getEvents';

const CATEGORIES: readonly EventCategory[] = ['lunar', 'solar', 'meteor_shower', 'launch'];
const DEFAULT_RANGE: SearchRange = 30;

export interface EventSearchFilters {
  categories: EventCategory[];
  toggleCategory: (category: EventCategory) => void;
  range: SearchRange;
  setRange: (range: SearchRange) => void;
  nearOn: boolean;
  setNearOn: (enabled: boolean) => void;
  location: ReturnType<typeof useDeviceLocation>;
}

const EventSearchFiltersContext = createContext<EventSearchFilters | null>(null);

/** Keeps the Agenda and Map filters and the requested device position together across routes. */
export function EventSearchFiltersProvider({ children }: { children: ReactNode }) {
  const [categories, setCategories] = useState<EventCategory[]>([]);
  const [range, setRange] = useState<SearchRange>(DEFAULT_RANGE);
  const [nearOn, setNearOn] = useState(false);
  const location = useDeviceLocation();

  const toggleCategory = useCallback((category: EventCategory) => {
    setCategories((chosen) =>
      CATEGORIES.filter((item) =>
        item === category ? !chosen.includes(item) : chosen.includes(item),
      ),
    );
  }, []);

  const value = useMemo(
    () => ({ categories, toggleCategory, range, setRange, nearOn, setNearOn, location }),
    [categories, toggleCategory, range, nearOn, location],
  );

  return (
    <EventSearchFiltersContext.Provider value={value}>
      {children}
    </EventSearchFiltersContext.Provider>
  );
}

export function useEventSearchFilters(): EventSearchFilters {
  const filters = useContext(EventSearchFiltersContext);
  if (!filters)
    throw new Error('useEventSearchFilters must be used inside EventSearchFiltersProvider');
  return filters;
}

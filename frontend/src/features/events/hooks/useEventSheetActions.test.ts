import { renderHook } from '@testing-library/react-native';

import { useEventSheetActions } from './useEventSheetActions';

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

afterEach(() => jest.clearAllMocks());

// The buttons of the summary of an event, shared by the map and the Events tab (TG-671).
describe('useEventSheetActions', () => {
  it('opens the outings of the event', async () => {
    const { result } = await renderHook(() => useEventSheetActions());

    result.current.onShowOutings('event-1');

    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/outings',
      params: { eventId: 'event-1' },
    });
  });

  it('opens the chat of the event (TG-955)', async () => {
    const { result } = await renderHook(() => useEventSheetActions());

    result.current.onShowChat('event-1');

    expect(mockRouter.push).toHaveBeenCalledWith('/chat/event-1?from=summary');
  });

  it('opens the zones recommended for the event', async () => {
    const { result } = await renderHook(() => useEventSheetActions());

    result.current.onShowZones('event-1');

    expect(mockRouter.push).toHaveBeenCalledWith('/zones/event-1');
  });

  it('opens the technical sheet of the event (TG-55)', async () => {
    const { result } = await renderHook(() => useEventSheetActions());

    result.current.onShowDetails('event-1');

    expect(mockRouter.push).toHaveBeenCalledWith('/events/event-1');
  });

  it('no longer has an action for the meeting points (TG-957)', async () => {
    const { result } = await renderHook(() => useEventSheetActions());

    expect(Object.keys(result.current).sort()).toEqual([
      'onOpenOuting',
      'onShowChat',
      'onShowDetails',
      'onShowOutings',
      'onShowZones',
    ]);
  });

  it('opens the page of an outing', async () => {
    const { result } = await renderHook(() => useEventSheetActions());

    result.current.onOpenOuting('outing-1');

    expect(mockRouter.push).toHaveBeenCalledWith('/outings/outing-1');
  });
});

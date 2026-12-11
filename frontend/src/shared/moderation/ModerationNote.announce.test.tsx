import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { ModerationNote } from './ModerationNote';

// announceForAccessibility is already a mock in jest-expo: spying on it keeps the calls of the
// previous test, so they are cleared first.
beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

const IN_REVIEW = "En revisió. Només tu el veus fins que s'aprovi";
const COLOR = '#334455';

/** The live region that speaks the change on Android and on the web. */
const liveRegion = () =>
  screen
    .queryAllByText(IN_REVIEW, { includeHiddenElements: true })
    .find((element) => element.props.accessibilityLiveRegion === 'polite');

// A change of status is a dynamic change (WCAG 4.1.3, TG-81 review of #274). Only going to review
// is said: approved is the usual end, in under a second for every message, and would be noise.
describe('tg81 ModerationNote: going to review is announced (TG-81)', () => {
  it.each([false, true])(
    'tg81 moderation note: pending to in_review is announced (inside a bubble: %s)',
    async (hiddenFromScreenReader) => {
      const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
      expect(Platform.OS).toBe('ios');
      const { rerender } = await render(
        <ModerationNote
          status="pending"
          color={COLOR}
          hiddenFromScreenReader={hiddenFromScreenReader}
        />,
      );
      expect(announce).not.toHaveBeenCalled();
      expect(liveRegion()).toBeUndefined();

      await rerender(
        <ModerationNote
          status="in_review"
          color={COLOR}
          hiddenFromScreenReader={hiddenFromScreenReader}
        />,
      );

      expect(announce).toHaveBeenCalledWith(IN_REVIEW);
      expect(announce).toHaveBeenCalledTimes(1);
      expect(liveRegion()).toBeDefined();
    },
  );

  it('tg81 moderation note: something already in review when it appears is not announced', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await render(<ModerationNote status="in_review" color={COLOR} />);

    expect(announce).not.toHaveBeenCalled();
    expect(liveRegion()).toBeUndefined();
  });

  it('tg81 moderation note: being approved is not announced', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const { rerender } = await render(<ModerationNote status="pending" color={COLOR} />);

    await rerender(<ModerationNote status="approved" color={COLOR} />);

    expect(announce).not.toHaveBeenCalled();
  });
});

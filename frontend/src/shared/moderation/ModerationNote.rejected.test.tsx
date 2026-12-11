import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import ca from '../../../locales/ca.json';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';
import { ModerationNote } from './ModerationNote';

// The icon as a plain view that says what it is and its weight, so the test can read it.
jest.mock('phosphor-react-native', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    ...jest.requireActual('phosphor-react-native'),
    Prohibit: ({ weight }: { weight?: string }) =>
      createElement(View, { testID: 'icon-Prohibit', weight }),
  };
});

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

const REJECTED = 'Rebutjat';
const LABEL = 'Rebutjat. Només tu el veus';
const HIDDEN = { includeHiddenElements: true };
const COLOR = '#334455';

describe('tg812 ModerationNote: the author sees what was rejected (TG-812)', () => {
  it('tg812 a rejected content says «Rebutjat», that only she sees it, with its icon', async () => {
    await render(<ModerationNote status="rejected" color={COLOR} />);

    expect(screen.getByText(REJECTED, HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText(LABEL)).toBeTruthy();
    expect(screen.getByTestId('icon-Prohibit', HIDDEN).props.weight).toBe('regular');
  });

  it('tg812 being rejected while on screen is announced', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const { rerender } = await render(<ModerationNote status="in_review" color={COLOR} />);

    await rerender(<ModerationNote status="rejected" color={COLOR} />);

    expect(announce).toHaveBeenCalledWith(LABEL);
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('tg812 something already rejected when it appears is not announced', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

    await render(<ModerationNote status="rejected" color={COLOR} />);

    expect(announce).not.toHaveBeenCalled();
  });

  it.each([
    ['ca', ca, 'Rebutjat', 'Només tu el veus'],
    ['es', es, 'Rechazado', 'Solo tú lo ves'],
    ['en', en, 'Rejected', 'Only you can see it'],
  ])('tg812 the %s texts of a rejected content', (_language, locale, status, onlyYou) => {
    expect(locale.moderation).toMatchObject({
      status: { rejected: status },
      onlyYouRejected: onlyYou,
    });
  });
});

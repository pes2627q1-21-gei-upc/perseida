import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { UnreadTotal } from './UnreadTotal';

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

// The announcements of the inbox (TG-65), now over the single list of chats (TG-865).
describe('UnreadTotal on iOS', () => {
  let announce: jest.SpyInstance;
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  });

  it('announces only the changes, not the first total after loading', async () => {
    const { rerender } = await render(<UnreadTotal count={undefined} />);
    await rerender(<UnreadTotal count={4} />);
    expect(screen.getByLabelText('4 missatges sense llegir')).toBeOnTheScreen();
    expect(announce).not.toHaveBeenCalled();

    await rerender(<UnreadTotal count={5} />);

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('5 missatges sense llegir');
  });

  it('announces that none is left even though the badge disappears', async () => {
    const { rerender } = await render(<UnreadTotal count={1} />);

    await rerender(<UnreadTotal count={0} />);

    expect(announce).toHaveBeenCalledWith('0 missatges sense llegir');
    expect(screen.queryByTestId('unread-badge')).toBeNull();
    expect(screen.queryByText('0 missatges sense llegir')).toBeNull();
  });
});

describe('UnreadTotal on Android', () => {
  let announce: jest.SpyInstance;
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  });

  it('is a live region only once the total changes', async () => {
    const { rerender } = await render(<UnreadTotal count={4} />);
    expect(screen.getByTestId('unread-badge').props.accessibilityLiveRegion).toBeUndefined();

    await rerender(<UnreadTotal count={5} />);

    expect(screen.getByTestId('unread-badge')).toHaveProp('accessibilityLiveRegion', 'polite');
    expect(announce).not.toHaveBeenCalled();
  });

  it('says that none is left, but not on the first result', async () => {
    const { rerender } = await render(<UnreadTotal count={0} />);
    expect(screen.queryByText('0 missatges sense llegir')).toBeNull();

    await rerender(<UnreadTotal count={2} />);
    await rerender(<UnreadTotal count={0} />);

    expect(screen.getByText('0 missatges sense llegir')).toHaveProp(
      'accessibilityLiveRegion',
      'polite',
    );
  });
});

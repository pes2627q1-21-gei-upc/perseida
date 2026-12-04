import { render, screen } from '@testing-library/react-native';

import i18n from '../../../shared/i18n';
import { SubscriptionStar } from './SubscriptionStar';

// Review of the PR #218: react-native-web does not read `accessibilityState`, so on the web the
// star was a <button> that never said whether the event is followed (WCAG 4.1.2). It is a
// toggle button: `aria-pressed` on the web, `accessibilityState` on Android and iOS.

const NAME = i18n.t('events.subscription.follow', { title: 'Full Moon' });

describe('SubscriptionStar: the state of the toggle (review of the PR #218)', () => {
  it.each([true, false])('says pressed=%s on the web too', async (subscribed) => {
    await render(
      <SubscriptionStar
        title="Full Moon"
        subscribed={subscribed}
        disabled={false}
        onPress={jest.fn()}
      />,
    );

    const star = screen.getByRole('button', { name: NAME });
    expect(star.props['aria-pressed']).toBe(subscribed);
    // Android and iOS keep reading it from accessibilityState.
    expect(star.props.accessibilityState).toEqual(
      expect.objectContaining({ selected: subscribed }),
    );
  });
});

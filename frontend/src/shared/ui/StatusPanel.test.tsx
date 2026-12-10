import { render, screen } from '@testing-library/react-native';

import { isOnGlass } from '../../../__mocks__/onGlass';
import { StatusPanel } from './StatusPanel';

const texts = { loadingLabel: 'Carregant', retry: 'Torna-ho a provar', retryHint: 'Recarrega' };

describe('StatusPanel', () => {
  // TG-658: on the sky of the posta theme the spinner was 2,33:1, under the 3:1 of WCAG 1.4.11.
  it('draws the loading spinner on glass, not straight on the sky', async () => {
    await render(<StatusPanel state="loading" texts={texts} />);

    expect(isOnGlass(screen.getByLabelText('Carregant'))).toBe(true);
  });

  // TG-62: the spinner is announced as a progress bar with its name, not as an anonymous image.
  it('the loading spinner is an accessible progressbar named with the loading text', async () => {
    await render(<StatusPanel state="loading" texts={texts} />);

    const bar = screen.getByRole('progressbar', { name: 'Carregant' });
    expect(bar).toBeOnTheScreen();
    expect(bar.props.accessible).toBe(true);
  });

  it('the error state has no progressbar', async () => {
    await render(<StatusPanel state="error" code="INTERNAL_ERROR" texts={texts} />);

    expect(screen.queryByRole('progressbar')).not.toBeOnTheScreen();
  });
});

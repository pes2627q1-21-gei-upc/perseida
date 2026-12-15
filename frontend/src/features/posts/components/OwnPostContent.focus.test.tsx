import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { saveTokens } from '../../auth/tokenStorage';
import { OwnPostContent } from './OwnPostContent';

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (key: string, value: string) => void store.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void store.delete(key)),
  };
});

const remove = { mutate: jest.fn(), reset: jest.fn(), isPending: false, error: null };

function tree(canEdit: boolean, onUpdate: () => Promise<unknown>) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <OwnPostContent
        postId="p1"
        text="Text"
        textStyle={undefined}
        own
        canEdit={canEdit}
        onUpdate={onUpdate}
        remove={remove}
      />
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await saveTokens({ accessToken: 'access-1', refreshToken: 'refresh-1' });
});

afterEach(() => jest.restoreAllMocks());

describe('OwnPostContent, the focus when the pencil is gone (TG-929 criteri 7)', () => {
  it('after saving, if the post can no longer be edited, the focus goes to «Esborra»', async () => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation();
    let rerender: (ui: React.ReactElement) => void = () => {};
    const onUpdate = async () => {
      // The update makes the post not editable (for example, moderation rejects it).
      rerender(tree(false, onUpdate));
    };
    const view = await render(tree(true, onUpdate));
    rerender = view.rerender;
    await fireEvent.press(screen.getByRole('button', { name: 'Edita' }));
    await fireEvent.changeText(screen.getByLabelText('La teva publicació'), 'Nou');
    send.mockClear();

    await fireEvent.press(screen.getByRole('button', { name: 'Desa' }));

    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'Edita' })).toBeNull();
    const target = send.mock.calls[0]?.[0] as { props?: { accessibilityLabel?: string } };
    expect(target.props?.accessibilityLabel).toBe('Esborra');
    expect(send.mock.calls[0]?.[1]).toBe('focus');
  });
});

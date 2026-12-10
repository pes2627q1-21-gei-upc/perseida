/**
 * TG-62 (PR 4a): the avatar of a user. The picture only if it is a plain https link (ADR-0024),
 * otherwise the initial of the name; decorative for screen readers because the name is written
 * next to it (WCAG 1.1.1).
 */
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Avatar } from './Avatar';

type Node = { type: string; props: Record<string, unknown>; children?: (Node | string)[] | null };

/** The <Image> of the rendered tree, if any (the picture has no role or label: it is decorative). */
function pictureOf(node: Node | Node[] | null): Node | null {
  if (!node) return null;
  if (Array.isArray(node)) return node.map(pictureOf).find(Boolean) ?? null;
  if (node.type === 'Image') return node;
  return pictureOf(
    (node.children ?? []).filter((child): child is Node => typeof child !== 'string'),
  );
}
const picture = () => pictureOf(screen.toJSON() as Node | Node[] | null);

describe('Avatar (TG-62)', () => {
  it('shows the picture when the uri is a plain https link', async () => {
    await render(<Avatar uri="https://example.com/marta.jpg" name="Marta Vidal" size={72} />);

    expect(picture()?.props.source).toEqual({ uri: 'https://example.com/marta.jpg' });
    expect(screen.queryByText('M', { includeHiddenElements: true })).toBeNull();
  });

  it.each([
    ['it is not https', 'http://example.com/a.jpg'],
    ['it is javascript:', 'javascript:alert(1)'],
    ['there is none (null)', null],
    ['there is none (undefined)', undefined],
    ['it is empty', ''],
  ])('shows the initial of the name when %s', async (_why, uri) => {
    await render(<Avatar uri={uri} name="marta Vidal" size={72} />);

    expect(picture()).toBeNull();
    expect(screen.getByText('M', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('shows ? for a user without a name', async () => {
    await render(<Avatar uri={null} name="" size={72} />);

    expect(screen.getByText('?', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('is decorative: hidden from screen readers, the text next to it names the user', async () => {
    await render(<Avatar uri="https://example.com/marta.jpg" name="Marta Vidal" size={72} />);

    const root = screen.toJSON() as { props: Record<string, unknown> };
    expect(root.props.accessibilityElementsHidden).toBe(true);
    expect(root.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('scales the letter with the size of the circle, not with a fixed size', async () => {
    const fontSizeAt = async (size: number) => {
      const { unmount } = await render(<Avatar uri={null} name="Marta" size={size} />);
      const style = StyleSheet.flatten(
        screen.getByText('M', { includeHiddenElements: true }).props.style,
      ) as { fontSize: number };
      unmount();
      return style.fontSize;
    };

    const small = await fontSizeAt(36);
    const big = await fontSizeAt(108);

    expect(big).toBeGreaterThan(small);
    for (const [size, fontSize] of [
      [36, small],
      [108, big],
    ] as const) {
      expect(fontSize).toBeGreaterThanOrEqual(size * 0.3);
      expect(fontSize).toBeLessThanOrEqual(size * 0.6);
    }
  });
});

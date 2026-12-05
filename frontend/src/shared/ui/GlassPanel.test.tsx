import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { GlassPanel } from './GlassPanel';

/** The wrapper of the panel and the view of its content: the parents of the child, innermost first. */
function layers() {
  const content = screen.getByText('Dins').parent!;
  const wrapper = content.parent!;
  return {
    wrapper: StyleSheet.flatten(wrapper.props.style),
    content: StyleSheet.flatten(content.props.style),
  };
}

describe('GlassPanel', () => {
  it('fills the height of its parent, in the wrapper and in the content, with fill (TG-646)', async () => {
    await render(
      <GlassPanel fill>
        <Text>Dins</Text>
      </GlassPanel>,
    );

    const { wrapper, content } = layers();
    expect(wrapper.flex).toBe(1);
    expect(content.flex).toBe(1);
  });

  it('does not fill by default', async () => {
    await render(
      <GlassPanel>
        <Text>Dins</Text>
      </GlassPanel>,
    );

    const { wrapper, content } = layers();
    expect(wrapper.flex).toBeUndefined();
    expect(content.flex).toBeUndefined();
  });
});

// TG-95 review: a menu that opens out of the panel (the language of the admin top bar) must not
// be cut by it. With clip={false} the panel keeps its look but does not hide what overflows.
describe('GlassPanel clipping (TG-95 criteri 3)', () => {
  // The prop is new: spread so that this file compiles before it exists (TDD, ADR-0028).
  const noClip = { clip: false } as object;

  it('TG-95 Criteri 3: with clip={false} neither the wrapper nor the content hides what overflows', async () => {
    await render(
      <GlassPanel {...noClip}>
        <Text>Dins</Text>
      </GlassPanel>,
    );

    const { wrapper, content } = layers();
    expect(wrapper.overflow).not.toBe('hidden');
    expect(content.overflow).not.toBe('hidden');
  });

  it('clips its content by default, as every other panel does', async () => {
    await render(
      <GlassPanel>
        <Text>Dins</Text>
      </GlassPanel>,
    );

    expect(layers().wrapper.overflow).toBe('hidden');
  });
});

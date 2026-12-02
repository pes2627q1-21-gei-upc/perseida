import { render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { StyleSheet } from 'react-native';

import { MARKER_SIZE } from '../markerIcon';
import { EventHero } from './EventHero';

const base = {
  category: 'lunar' as const,
  title: 'Eclipsi total de Lluna',
  categoryLabel: 'Lluna',
  activeLabel: null,
  whenText: '3 març 2026, 12:33',
  whereText: null,
};

describe('EventHero', () => {
  it('has the title as the heading of the page', async () => {
    await render(<EventHero {...base} />);

    expect(screen.getByRole('header', { name: 'Eclipsi total de Lluna' })).toBeOnTheScreen();
  });

  it('says the category and when it happens as text', async () => {
    await render(<EventHero {...base} />);

    expect(screen.getByText('Lluna')).toBeOnTheScreen();
    expect(screen.getByText('3 març 2026, 12:33')).toBeOnTheScreen();
  });

  it('says where only when it knows', async () => {
    await render(<EventHero {...base} whereText="Visible des d'Europa" />);

    expect(screen.getByText("Visible des d'Europa")).toBeOnTheScreen();
  });

  it('does not show the active chip unless it is active', async () => {
    await render(<EventHero {...base} />);

    expect(screen.queryByText('Actiu ara')).toBeNull();
  });

  it('shows the active chip as text beside its icon, never as colour alone', async () => {
    await render(<EventHero {...base} activeLabel="Actiu ara" />);

    expect(screen.getByText('Actiu ara')).toBeOnTheScreen();
  });

  it('wears an orb twice the size of the one of the map', async () => {
    await render(<EventHero {...base} activeLabel="Actiu ara" />);

    const orb = screen.getByTestId('event-orb', { includeHiddenElements: true });
    expect(StyleSheet.flatten(orb.props.style).width).toBe(MARKER_SIZE * 2);
  });

  it('gives the title to the ref, so the page can put the focus there', async () => {
    const titleRef = createRef<never>();

    await render(<EventHero {...base} titleRef={titleRef} />);

    expect(titleRef.current).not.toBeNull();
  });

  it('leaves out the time when it does not know it', async () => {
    await render(<EventHero {...base} whenText={null} whereText={null} />);

    expect(screen.queryByText('3 març 2026, 12:33')).toBeNull();
    expect(screen.getByRole('header', { name: 'Eclipsi total de Lluna' })).toBeOnTheScreen();
  });

  it('has no line of time and place when it knows neither', async () => {
    await render(<EventHero {...base} whenText={null} whereText={null} />);

    expect(screen.queryByTestId('hero-meta')).toBeNull();
  });

  it('keeps the line of time and place when it knows one of them', async () => {
    await render(<EventHero {...base} whenText={null} whereText="Visible des d'Europa" />);

    expect(screen.getByTestId('hero-meta')).toBeOnTheScreen();
  });
});

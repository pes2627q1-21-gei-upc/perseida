import { phaseDiscPath } from './phaseDisc';

// Centred on the origin, radius 10: the top of the disc is (0, -10), the bottom (0, 10).
describe('phaseDiscPath', () => {
  it('draws nothing for a new Moon', () => {
    expect(phaseDiscPath(0, true, 10)).toBeNull();
  });

  it('draws nothing when the illumination is unknown', () => {
    expect(phaseDiscPath(null, true, 10)).toBeNull();
    expect(phaseDiscPath(Number.NaN, true, 10)).toBeNull();
  });

  it('draws the whole disc for a full Moon', () => {
    expect(phaseDiscPath(100, true, 10)).toBe('M 0 -10 A 10 10 0 0 1 0 10 A 10 10 0 0 1 0 -10 Z');
  });

  it('draws the right half, with a straight terminator, at first quarter', () => {
    expect(phaseDiscPath(50, true, 10)).toBe('M 0 -10 A 10 10 0 0 1 0 10 A 0 10 0 0 0 0 -10 Z');
  });

  it('draws a crescent on the right when less than half is lit', () => {
    expect(phaseDiscPath(25, true, 10)).toBe('M 0 -10 A 10 10 0 0 1 0 10 A 5 10 0 0 0 0 -10 Z');
  });

  it('draws a gibbous Moon when more than half is lit', () => {
    expect(phaseDiscPath(75, true, 10)).toBe('M 0 -10 A 10 10 0 0 1 0 10 A 5 10 0 0 1 0 -10 Z');
  });

  it('lights the right side when it is not known whether the Moon waxes', () => {
    expect(phaseDiscPath(25, null, 10)).toBe(phaseDiscPath(25, true, 10));
  });

  it('mirrors the shape to the left when the Moon wanes', () => {
    expect(phaseDiscPath(25, false, 10)).toBe('M 0 -10 A 10 10 0 0 0 0 10 A 5 10 0 0 1 0 -10 Z');
    expect(phaseDiscPath(75, false, 10)).toBe('M 0 -10 A 10 10 0 0 0 0 10 A 5 10 0 0 0 0 -10 Z');
  });

  it('keeps the illumination between 0 and 100', () => {
    expect(phaseDiscPath(120, true, 10)).toBe(phaseDiscPath(100, true, 10));
    expect(phaseDiscPath(-5, true, 10)).toBeNull();
  });

  it('scales with the radius and rounds the terminator to two decimals', () => {
    expect(phaseDiscPath(33, true, 46)).toBe('M 0 -46 A 46 46 0 0 1 0 46 A 15.64 46 0 0 0 0 -46 Z');
  });
});

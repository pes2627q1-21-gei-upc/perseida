import { jitter } from './backoff';

// TG-66 (revisió 2.5): the wait of a retry is between half the base and the base, so clients do
// not all come back at once.
describe('jitter', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    [0, 500],
    [0.5, 750],
    [0.999, 999.5],
  ])('with Math.random() = %s waits %s ms of a base of 1000', (random, expected) => {
    jest.spyOn(Math, 'random').mockReturnValue(random);

    expect(jitter(1000)).toBeCloseTo(expected);
  });

  it('never waits less than half the base nor more than the base', () => {
    for (let i = 0; i < 100; i += 1) {
      const wait = jitter(4000);
      expect(wait).toBeGreaterThanOrEqual(2000);
      expect(wait).toBeLessThanOrEqual(4000);
    }
  });
});

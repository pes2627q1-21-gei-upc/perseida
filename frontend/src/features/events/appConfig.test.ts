import appConfig from '../../../app.json';

describe('Android navigation configuration', () => {
  it('enables Android predictive back', () => {
    expect(appConfig.expo.android.predictiveBackGestureEnabled).toBe(true);
  });
});

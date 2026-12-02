import fs from 'fs';
import path from 'path';

// TG-75 (task TG-776): the build-time config of expo-notifications (small icon, accent colour
// and default channel of Android), read from app.json as the Expo prebuild does.
const ROOT = path.resolve(__dirname, '../../..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')) as {
  expo: { plugins: unknown[] };
};

function pluginOptions(): Record<string, unknown> | undefined {
  const entry = config.expo.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-notifications',
  ) as [string, Record<string, unknown>] | undefined;
  return entry?.[1];
}

describe('expo-notifications plugin in app.json (TG-75)', () => {
  it('is configured with options, not as a bare string', () => {
    expect(pluginOptions()).toBeDefined();
  });

  it('uses the monochrome notification icon, which exists', () => {
    const options = pluginOptions();

    expect(options?.icon).toBe('./assets/notification-icon.png');
    expect(fs.existsSync(path.join(ROOT, 'assets', 'notification-icon.png'))).toBe(true);
  });

  it('has an accent colour as a hex string', () => {
    expect(pluginOptions()?.color).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('uses event-reminders as the default Android channel', () => {
    expect(pluginOptions()?.defaultChannel).toBe('event-reminders');
  });
});

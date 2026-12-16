import { type Page, type APIRequestContext } from '@playwright/test';

import { expect, test } from './fixtures';

const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:8000';

async function login(page: Page, request: APIRequestContext, role: 'admin' | 'user') {
  const response = await request.post(`${api}/api/auth/test-login`, { data: { role } });
  expect(response.ok()).toBeTruthy();
  const tokens = (await response.json()) as { access_token: string; refresh_token: string };
  if (role === 'admin') {
    await page.goto('/admin/login');
    await page.evaluate(
      ({ access, refresh }) => {
        sessionStorage.setItem('perseida.accessToken', access);
        sessionStorage.setItem('perseida.refreshToken', refresh);
      },
      { access: tokens.access_token, refresh: tokens.refresh_token },
    );
  }
}

test('four status filters fit and work at 360 px', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await login(page, request, 'admin');
  await page.goto('/admin/panel/users');
  const filters = page.getByRole('radiogroup').getByRole('radio');
  await expect(filters).toHaveCount(4);
  await expect(page.getByTestId('users-count')).not.toBeEmpty();
  for (const filter of await filters.all()) {
    await expect(filter).toBeVisible();
    const box = await filter.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    await filter.click();
    await expect(filter).toBeChecked();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('suspension dialog contains focus and returns it to its opener', async ({ page, request }) => {
  await login(page, request, 'user');
  await login(page, request, 'admin');
  await page.goto('/admin/panel/users');
  await expect(page.getByTestId('users-count')).not.toBeEmpty();
  const opener = page
    .getByRole('button', { name: /^Suspèn / })
    .and(page.locator(':not([disabled]):not([aria-disabled="true"])'))
    .first();
  await expect(opener).toHaveText('Suspèn');
  await expect(opener).toBeEnabled();
  await expect(opener).toHaveText('Suspèn');
  await opener.click();
  const dialog = page.getByTestId('suspend-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('textarea')).toBeFocused();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('focus follows both steps of the suspension dialog', async ({ page, request }) => {
  await login(page, request, 'user');
  await login(page, request, 'admin');
  await page.goto('/admin/panel/users');
  await expect(page.getByTestId('users-count')).not.toBeEmpty();
  const opener = page
    .getByRole('button', { name: /^Suspèn / })
    .and(page.locator(':not([disabled]):not([aria-disabled="true"])'))
    .first();
  await expect(opener).toHaveText('Suspèn');
  await opener.click();
  const dialog = page.getByTestId('suspend-dialog');
  const reason = dialog.getByLabel('Motiu de la suspensió');
  await reason.fill('Motiu de prova');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const next = dialog.getByRole('button', { name: 'Continua' });
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  const back = dialog.getByRole('button', { name: 'Enrere' });
  await expect(back).toBeFocused();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue('Motiu de prova');
});

// The language of the account (Catalan for the seeded admin) wins over the one of the browser
// (useStartupLanguage), so the test chooses the language in the menu, as a person would.
for (const [name, title] of [
  ['Español', 'Bienvenida al panel de administración de Perseida'],
  ['English', 'Welcome to the Perseida admin panel'],
] as const) {
  test(`renders translated panel text in ${name}`, async ({ page, request }) => {
    await login(page, request, 'admin');
    await page.goto('/admin/panel');
    await page.getByRole('button', { name: /^Idioma:/ }).click();
    await page.getByRole('radio', { name }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  });
}

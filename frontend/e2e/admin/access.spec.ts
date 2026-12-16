import { type Page, type APIRequestContext } from '@playwright/test';

import { expect, test } from './fixtures';

type Role = 'admin' | 'moderator' | 'user';
const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:8000';

async function loginAs(page: Page, request: APIRequestContext, role: Role) {
  const response = await request.post(`${api}/api/auth/test-login`, { data: { role } });
  expect(response.ok()).toBeTruthy();
  const tokens = (await response.json()) as { access_token: string; refresh_token: string };
  await page.goto('/admin/login');
  await page.evaluate(
    ({ access, refresh }) => {
      sessionStorage.setItem('perseida.accessToken', access);
      sessionStorage.setItem('perseida.refreshToken', refresh);
    },
    { access: tokens.access_token, refresh: tokens.refresh_token },
  );
}

for (const role of ['admin', 'moderator'] as const) {
  test(`${role} can open the panel`, async ({ page, request }) => {
    await loginAs(page, request, role);
    await page.goto('/admin/panel');
    await expect(page.getByTestId('admin-shell')).toBeVisible();
    await expect(page.getByTestId('panel-home')).toBeVisible();
  });
}

test('a regular user is denied access', async ({ page, request }) => {
  await loginAs(page, request, 'user');
  await page.goto('/admin/panel');
  await expect(page.getByTestId('no-access-live-region')).toBeVisible();
  await expect(page.getByTestId('admin-shell')).toHaveCount(0);
});

test('a visitor without a session is sent to login', async ({ page }) => {
  await page.goto('/admin/panel');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId('login-screen')).toBeVisible();
});

test('sign out clears both tokens and returns to login', async ({ page, request }) => {
  await loginAs(page, request, 'admin');
  await page.goto('/admin/panel');
  await expect(page.getByTestId('panel-home')).toBeVisible();
  await page.getByTestId('logout-button').click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId('login-screen')).toBeVisible();
  expect(
    await page.evaluate(() => [
      sessionStorage.getItem('perseida.accessToken'),
      sessionStorage.getItem('perseida.refreshToken'),
    ]),
  ).toEqual([null, null]);
});

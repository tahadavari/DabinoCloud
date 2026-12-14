import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function expectFitsViewport(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

const screens = [
  { href: '/', title: 'Overview' }, { href: '/servers', title: 'Servers' }, { href: '/customers', title: 'Customers' },
  { href: '/ips', title: 'IP pool' }, { href: '/operations', title: 'Operations' },
];

test('workspace and inventory fit 320px through wide desktop', async ({ page }) => {
  test.setTimeout(75000);
  await page.setViewportSize({ width: 320, height: 750 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expectFitsViewport(page);
  await page.getByText('Use a demo account').click();
  await page.getByRole('button', { name: 'Owner', exact: true }).click();
  await expect(page.getByLabel('Username')).toHaveValue('owner');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

  for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: width > 960 ? 1000 : 780 });
    for (const screen of screens) {
      await page.goto(screen.href);
      await expect(page.getByRole('heading', { name: screen.title, exact: true })).toBeVisible();
      await expect(page.locator('main .state .spin')).toHaveCount(0);
      await expectFitsViewport(page);
    }
    const nav = page.getByRole('navigation', { name: 'Workspace' });
    await expect(nav.getByRole('link', { name: 'Operations' })).toHaveAttribute('aria-current', 'page');
    const box = await nav.getByRole('link', { name: 'IP pool' }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});

test('keyboard dialog stays in view on a short landscape screen and restores focus', async ({ page, request }) => {
  const csrf = await (await request.get('/api/auth/csrf')).json();
  const login = await request.post('/api/auth/login', { data: { username: 'owner', password: 'Local-Owner-Desk-2026!' },
    headers: { 'X-CSRF-Token': csrf.token } });
  expect(login.ok()).toBeTruthy();
  const { cookies } = await request.storageState();
  await page.context().addCookies(cookies);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 780, height: 360 });
  await page.goto('/servers');
  const trigger = page.getByRole('button', { name: 'Create server' });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Create server' });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds?.height).toBeLessThanOrEqual(360);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await expectFitsViewport(page);
});

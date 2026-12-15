import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const baseURL = process.env.DABINO_CAPTURE_URL ?? 'http://127.0.0.1:8097';
if (new URL(baseURL).hostname !== '127.0.0.1') throw new Error('Use an isolated local demo stack.');
const output = new URL('../../docs/presentation/showcase/assets/', import.meta.url);
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: process.env.DESK_BROWSER_CHANNEL ?? 'chrome' });
try {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  const request = context.request;
  const config = await request.get('/api/auth/config');
  if (!(await config.json()).demo) throw new Error('Demo controls must be enabled.');

  async function mutate(path, data, method = 'POST', key) {
    const csrf = await request.get('/api/auth/csrf');
    const result = await request.fetch('/api' + path, { method, data, headers: {
      'X-CSRF-Token': (await csrf.json()).token,
      ...(key ? { 'Idempotency-Key': key } : {}),
    } });
    if (!result.ok()) throw new Error(`${path}: ${result.status()} ${await result.text()}`);
    return result.status() === 204 ? undefined : result.json();
  }

  async function shot(name, locator = page.locator('body')) {
    await page.evaluate(() => document.fonts.ready);
    await locator.screenshot({ path: fileURLToPath(new URL(name + '.png', output)), animations: 'disabled', caret: 'hide', scale: 'device' });
    console.log('Captured', name);
  }

  async function go(url, heading) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
  }

  async function waitForRunning(server) {
    await expect.poll(async () => (await (await request.get('/api/servers/' + server.id)).json()).server.status, { timeout: 24000 }).toBe('running');
  }

  await go('/', 'Sign in');
  await shot('sign-in');
  await mutate('/auth/login', { username: 'owner', password: 'Local-Owner-Desk-2026!' });
  const north = await mutate('/customers', { name: 'Northstar Labs', email: 'northstar@example.test' });
  const tide = await mutate('/customers', { name: 'Tide Systems', email: 'tide@example.test' });
  await mutate('/customers/' + north.id + '/statuses/verified', undefined, 'PUT');
  await mutate('/customers/' + north.id + '/statuses/active', undefined, 'PUT');
  await mutate('/customers/' + tide.id + '/statuses/flagged', undefined, 'PUT');
  await mutate('/customers/' + north.id + '/top-ups', { amount: 12500, note: 'Demo account funding' }, 'POST', randomUUID());
  await mutate('/customers/' + tide.id + '/top-ups', { amount: 7500, note: 'Demo account funding' }, 'POST', randomUUID());

  await go('/customers', 'Customers');
  await expect(page.getByText('Northstar Labs', { exact: true })).toBeVisible();
  await shot('customers');

  await mutate('/ops/faults', { beforeRate: 0, afterRate: 0, latencySeconds: 0, nextFailure: 'after' }, 'PUT');
  await go('/operations', 'Operations');
  await shot('fault-controls');
  const web = await mutate('/servers', { name: 'northstar-web-01', customerId: north.id }, 'POST', randomUUID());
  const db = await mutate('/servers', { name: 'tide-db-01', customerId: tide.id }, 'POST', randomUUID());
  await waitForRunning(web);
  await waitForRunning(db);
  const extra = await mutate('/servers/' + web.id + '/ips');
  await mutate('/ops/clock', { minutes: 20 });
  await Promise.all([mutate('/ops/billing'), mutate('/ops/billing')]);
  await go('/servers/' + web.id, 'northstar-web-01');
  await shot('server-detail');

  await go('/servers?q=northstar&status=running', 'Servers');
  await expect(page.getByRole('link', { name: 'northstar-web-01' })).toBeVisible();
  await shot('server-search');

  await page.goto('/ips?ip=' + extra.id);
  await page.getByRole('button', { name: 'Change assignment', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Change assignment for/ });
  await dialog.getByLabel('Find a server').fill('tide');
  const destination = dialog.getByRole('combobox', { name: 'Destination' });
  await expect(destination.getByRole('option')).toHaveCount(3);
  await destination.selectOption(db.id);
  await shot('ip-transfer');
  await dialog.getByRole('button', { name: 'Save assignment' }).click();
  await expect(page.getByRole('status')).toContainText('assignment updated');

  await mutate('/ops/clock', { minutes: 45 });
  await mutate('/ops/billing');
  await go('/customers/' + north.id, 'Northstar Labs');
  await expect(page.getByRole('heading', { name: 'Money movements' })).toBeVisible();
  await shot('wallet');
  const ledger = await (await request.get('/api/customers/' + north.id + '/ledger')).json();
  const charge = ledger.find(entry => entry.resourceId === extra.id && entry.kind === 'ip_charge');
  if (!charge) throw new Error('The transfer scenario produced no IP charge.');
  await go('/billing/replay/' + charge.id, 'Billing Replay');
  await expect(page.getByRole('region', { name: 'Why this payer?' })).toContainText('Northstar Labs');
  await expect(page.getByText('Assignment changed', { exact: true })).toBeVisible();
  await shot('replay');
  await shot('hour-evidence', page.getByRole('region', { name: 'Recorded hours' }));

  await go('/operations', 'Operations');
  await expect(page.getByRole('heading', { name: 'Application clock' })).toBeVisible();
  await shot('operations');
  await go('/', 'Overview');
  await shot('overview');
  await page.getByRole('button', { name: 'Language: فارسی' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page).toHaveTitle('دابینو | میز صورتحساب');
  await shot('persian');
  const live = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  await live.goto('https://dabino.ir/');
  await expect(live.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await live.evaluate(() => document.fonts.ready);
  await live.screenshot({ path: fileURLToPath(new URL('live-sign-in.png', output)), animations: 'disabled' });
} finally {
  await browser.close();
}

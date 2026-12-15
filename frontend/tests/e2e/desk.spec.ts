import { expect, test, type APIRequestContext } from '@playwright/test';

async function mutate(request: APIRequestContext, path: string, data?: unknown, method = 'POST', idempotencyKey?: string) {
  const csrf = await request.get('/api/auth/csrf');
  expect(csrf.ok()).toBeTruthy();
  const { token } = await csrf.json();
  const result = await request.fetch(`/api${path}`, { method, data, headers: {
    'X-CSRF-Token': token, ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
  } });
  expect(result.ok(), await result.text()).toBeTruthy();
  return result.status() === 204 ? undefined : result.json();
}

test('staff workflow reconciles usage and replays payers across an IP transfer', async ({ page, context }) => {
  await page.goto('/');
  await page.getByLabel('Username').fill('owner');
  await page.getByLabel('Password', { exact: true }).fill('Local-Owner-Desk-2026!');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

  const suffix = Date.now();
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Create customer' }).click();
  const customerForm = page.getByRole('dialog', { name: 'Create customer' });
  await customerForm.getByLabel('Name', { exact: true }).fill(`Acme ${suffix}`);
  await customerForm.getByLabel('Email address').fill(`acme-${suffix}@example.test`);
  await customerForm.getByRole('button', { name: 'Create customer' }).click();
  await expect(page).toHaveURL(/\/customers\/[\da-f-]+$/);
  const first = { id: new URL(page.url()).pathname.split('/').at(-1)! };
  const second = await mutate(context.request, '/customers', { name: `Beta ${suffix}`, email: `beta-${suffix}@example.test` });
  await page.getByRole('button', { name: 'Top up wallet' }).click();
  const topUp = page.getByRole('dialog', { name: 'Top up wallet' });
  await topUp.getByLabel('Amount (USD)').fill('25.00');
  await topUp.getByRole('button', { name: 'Top up wallet' }).click();
  await expect(topUp).not.toBeVisible();
  await expect(page.getByRole('cell', { name: '$25.00' })).toBeVisible();
  await page.getByRole('row').filter({ hasText: '$25.00' }).getByRole('link', { name: 'Replay' }).click();
  await expect(page.getByRole('heading', { name: 'Billing Replay' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Wallet credited' })).toBeVisible();
  // A reused pool address can still have an hour purchased by an earlier scenario.
  await mutate(context.request, '/ops/clock', { minutes: 61 });
  await mutate(context.request, '/ops/faults', { beforeRate: 0, afterRate: 0, latencySeconds: 0, nextFailure: 'after' }, 'PUT');
  await page.goto('/servers');
  await page.getByRole('button', { name: 'Create server' }).click();
  const serverForm = page.getByRole('dialog', { name: 'Create server' });
  await serverForm.getByLabel('Server name').fill(`web-${suffix}`);
  await serverForm.getByLabel('Find a customer').fill(`Acme ${suffix}`);
  const customerPicker = serverForm.getByRole('combobox', { name: 'Customer', exact: true });
  await expect(customerPicker.getByRole('option')).toHaveCount(2);
  await customerPicker.selectOption({ label: `Acme ${suffix} · acme-${suffix}@example.test` });
  await serverForm.getByRole('button', { name: 'Create server' }).click();
  await expect(page).toHaveURL(/\/servers\/[\da-f-]+$/);
  const a = { id: new URL(page.url()).pathname.split('/').at(-1)! };
  await expect.poll(async () => {
    const detail = await context.request.get(`/api/servers/${a.id}`);
    return (await detail.json()).server?.status;
  }, { timeout: 16000 }).toBe('running');
  const b = await mutate(context.request, '/servers', { name: `db-${suffix}`, customerId: second.id }, 'POST', crypto.randomUUID());
  await expect.poll(async () => {
    const detail = await context.request.get(`/api/servers/${b.id}`);
    return (await detail.json()).server?.status;
  }, { timeout: 16000 }).toBe('running');

  await page.goto(`/servers?q=web-${suffix}&status=running`);
  await expect(page.getByRole('link', { name: `web-${suffix}` })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Search', { exact: true })).toHaveValue(`web-${suffix}`);
  await expect(page.getByRole('link', { name: `web-${suffix}` })).toBeVisible();

  const extra = await mutate(context.request, `/servers/${a.id}/ips`);
  await mutate(context.request, '/ops/clock', { minutes: 20 });
  await Promise.all([mutate(context.request, '/ops/billing'), mutate(context.request, '/ops/billing')]);
  await page.goto(`/ips?ip=${extra.id}`);
  await page.getByRole('button', { name: 'Change assignment', exact: true }).click();
  const assignment = page.getByRole('dialog', { name: /Change assignment for/ });
  await assignment.getByLabel('Find a server').fill(`db-${suffix}`);
  const destination = assignment.getByRole('combobox', { name: 'Destination' });
  await expect(destination.getByRole('option')).toHaveCount(3);
  await destination.selectOption(b.id);
  await assignment.getByRole('button', { name: 'Save assignment' }).click();
  await expect(page.getByRole('status')).toContainText('assignment updated');
  await mutate(context.request, '/ops/clock', { minutes: 45 });
  await mutate(context.request, '/ops/billing');
  await page.goto(`/customers/${first.id}`);
  await expect(page.getByRole('heading', { name: 'Money movements' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '$25.00' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'server charge' })).toHaveCount(2);

  const ledger = await (await context.request.get(`/api/customers/${first.id}/ledger`)).json();
  const firstIpCharge = ledger.find((entry: { resourceId: string; kind: string }) => entry.resourceId === extra.id && entry.kind === 'ip_charge');
  expect(firstIpCharge, 'The first customer purchased the hour for the transferred IP').toBeDefined();
  await page.locator(`a[href="/billing/replay/${firstIpCharge.id}"]`).click();
  await expect(page.getByRole('heading', { name: 'Billing Replay' })).toBeVisible();
  const payer = page.getByRole('region', { name: 'Why this payer?' });
  await expect(payer).toContainText(`Acme ${suffix}`);
  await expect(payer).toContainText('next eligible hour');
  const transfer = page.getByRole('listitem').filter({ hasText: `web-${suffix} (Acme ${suffix}) → db-${suffix} (Beta ${suffix})` });
  await expect(transfer.getByText('Assignment changed', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 760 });
  const nextPayer = page.getByRole('region', { name: 'Recorded hours' }).getByRole('button', { name: new RegExp(`Beta ${suffix}`) });
  await nextPayer.focus();
  await nextPayer.press('Enter');
  await expect(nextPayer).toHaveAttribute('aria-pressed', 'true');
  await expect(payer).toContainText(`Beta ${suffix}`);
  await expect(page).toHaveURL(/[?&]hour=/);
  await page.reload();
  await expect(payer).toContainText(`Beta ${suffix}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  const replayUrl = page.url();
  await page.getByRole('button', { name: 'Language: فارسی' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const persianPayer = page.getByRole('region', { name: 'چرا این مشتری پرداخت کرده است؟' });
  await expect(persianPayer).toContainText(`Beta ${suffix}`);
  await expect(persianPayer).toContainText('اولین ساعت مشمول بعدی');
  await expect(page.getByRole('heading', { name: 'بازخوانی صورتحساب' })).toBeVisible();
  expect(page.url()).toBe(replayUrl);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(persianPayer).toContainText(`Beta ${suffix}`);
  await page.getByRole('button', { name: 'زبان: English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await page.setViewportSize({ width: 1280, height: 900 });
  const refund = await mutate(context.request, `/customers/${first.id}/refunds`, { amount: 5, originalEntryId: firstIpCharge.id }, 'POST', crypto.randomUUID());
  await page.goto(`/billing/replay/${refund.id}`);
  await expect(page.getByRole('link', { name: 'Open original charge' })).toHaveAttribute('href', `/billing/replay/${firstIpCharge.id}`);
  await expect(payer).toContainText(`Acme ${suffix}`);

  await page.goto(`/servers/${a.id}`);
  await page.getByRole('button', { name: 'Terminate server' }).click();
  await page.getByRole('dialog', { name: `Terminate web-${suffix}?` }).getByRole('button', { name: 'Terminate server' }).click();
  await mutate(context.request, `/servers/${b.id}/terminate`);
  await expect.poll(async () => {
    const detail = await context.request.get(`/api/servers/${a.id}`);
    return (await detail.json()).server?.status;
  }, { timeout: 16000 }).toBe('terminated');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('locale persists from the login screen and localizes the mobile workspace', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto('/servers?status=running');
  await expect(page).toHaveTitle('Dabino | Billing Desk');
  await expect(page.getByRole('link', { name: 'Dabino Billing Desk' })).toBeVisible();
  await page.getByRole('button', { name: 'Language: فارسی' }).click();
  await expect(page.getByRole('heading', { name: 'ورود' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page).toHaveTitle('دابینو | میز صورتحساب');
  await expect(page.getByRole('link', { name: 'دابینو میز صورتحساب' })).toBeVisible();
  await page.getByLabel('نام کاربری').fill('owner');
  await page.getByLabel('رمز عبور', { exact: true }).fill('Local-Owner-Desk-2026!');
  await page.getByRole('button', { name: 'ورود', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'سرورها', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/servers\?status=running$/);
  await expect(page.getByRole('combobox', { name: 'وضعیت', exact: true })).toHaveValue('running');
  await page.getByRole('button', { name: 'ایجاد سرور' }).click();
  const dialog = page.getByRole('dialog', { name: 'ایجاد سرور' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('نام سرور')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  await page.getByRole('button', { name: 'زبان: English' }).click();
  await expect(page.getByRole('heading', { name: 'Servers', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Dabino | Billing Desk');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page).toHaveURL(/\/servers\?status=running$/);
});

test('public demo links select the requested role on the demo login only', async ({ page }) => {
  await page.route('**/api/auth/config', route => route.fulfill({
    json: { demo: false, demoUrl: 'https://demo.dabino.ir' },
  }));
  await page.goto('/?role=owner');
  await page.getByText('Use a demo account').click();
  await expect(page.getByRole('link', { name: 'Owner', exact: true })).toHaveAttribute('href', 'https://demo.dabino.ir/?role=owner');
  await expect(page.getByRole('link', { name: 'Support', exact: true })).toHaveAttribute('href', 'https://demo.dabino.ir/?role=support');
  await expect(page.getByRole('link', { name: 'Viewer', exact: true })).toHaveAttribute('href', 'https://demo.dabino.ir/?role=viewer');
  await expect(page.getByLabel('Username')).toHaveValue('');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');

  await page.unroute('**/api/auth/config');
  await page.goto('/?role=viewer');
  await expect(page.getByLabel('Username')).toHaveValue('viewer');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Operations', exact: true })).toHaveCount(0);
});

test('server search distinguishes loading, empty results, and API failure', async ({ page, context }) => {
  await mutate(context.request, '/auth/login', { username: 'viewer', password: 'Local-Viewer-Desk-2026!' });
  const emptyReply = Promise.withResolvers<void>();
  await page.route('**/api/servers?**', async route => {
    const search = new URL(route.request().url()).searchParams.get('q');
    if (search === 'empty-proof') {
      await emptyReply.promise;
      await route.fulfill({ json: { items: [], total: 0, page: 1, limit: 25 } });
    } else if (search === 'error-proof') {
      await route.fulfill({ status: 503, json: { title: 'Test service unavailable' } });
    } else {
      await route.continue();
    }
  });
  await page.goto('/servers?q=empty-proof');
  try {
    await expect(page.getByRole('status')).toHaveText('Loading servers…');
  } finally {
    emptyReply.resolve();
  }
  await expect(page.getByText('No matching servers.')).toBeVisible();
  await page.goto('/servers?q=error-proof');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Test service unavailable');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

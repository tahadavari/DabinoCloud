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

test('staff browser workflow bills confirmed usage and reconciles a dishonest create', async ({ page, context }) => {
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

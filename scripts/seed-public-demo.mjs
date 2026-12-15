import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = new URL(process.argv[2] ?? 'https://demo.dabino.ir');
const local = ['localhost', '127.0.0.1'].includes(origin.hostname);
if (origin.href !== 'https://demo.dabino.ir/' && !(local && origin.protocol === 'http:' && origin.pathname === '/' && !origin.search && !origin.hash && !origin.username && !origin.password)) {
  throw new Error('Use https://demo.dabino.ir or a local demo origin.');
}

const cookies = new Map();
let csrf;
async function call(path, { method = 'GET', data, key } = {}) {
  const headers = {};
  if (cookies.size) headers.Cookie = [...cookies.values()].join('; ');
  if (csrf) headers['X-CSRF-Token'] = csrf;
  if (key) headers['Idempotency-Key'] = key;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(`/api${path}`, origin), {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
    redirect: 'error', signal: AbortSignal.timeout(70_000),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0];
    cookies.set(pair.slice(0, pair.indexOf('=')), pair);
  }
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return response.status === 204 ? undefined : response.json();
}
const post = (path, data, key) => call(path, { method: 'POST', data, key });
const put = (path, data) => call(path, { method: 'PUT', data });

const demo = await call('/auth/config');
if (!demo.demo) throw new Error('Demo mode must be enabled.');
csrf = (await call('/auth/csrf')).token;
await post('/auth/login', { username: 'owner', password: 'Local-Owner-Desk-2026!' });
csrf = (await call('/auth/csrf')).token;
const operations = await call('/ops');
if (!operations.isSimulated || !operations.controlsEnabled) throw new Error('A simulated demo clock is required.');

const names = [
  'Atlas Commerce', 'Juniper Analytics', 'Cedar Health Labs', 'Nava Studio', 'Orbit Logistics',
  'Pebble Learning', 'Blue Oak Media', 'Rivermark Retail', 'Citrine Research', 'Mehr Digital',
  'Lumen Publishing', 'Harbor Robotics', 'Aster Finance', 'Northstar Travel', 'Metric Foundry',
  'Nimbus Weather', 'Slate Creative', 'Firline Networks', 'Aria Maps', 'Rook Games',
  'سپهر داده', 'آوای تصویر', 'پارس‌آموز', 'روشن‌راه', 'نوین‌پرداز',
  'Oakleaf Systems', 'Opal Markets', 'Marigold Design', 'Saffron Labs', 'Sable Security',
  'Ember Hosting', 'Stonebridge Data', 'Darya Telecom', 'Vista Search', 'Delta Assembly',
  'Kite Streaming', 'Mosaic Press', 'Prism Freight', 'Silverline Energy', 'Pinecrest Audio',
  'Brookside Works', 'Maple Street Apps', 'Roshan Cloud', 'Horizon Archive', 'Cobalt Survey',
  'Fieldnote Collective', 'Tern Interactive', 'Coral Grove', 'Redwood Events', 'Rainbird Compute',
];

function stableKey(label) {
  const hex = createHash('sha256').update(`dabino-showcase-v1/${label}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

async function inBatches(items, action) {
  const results = [];
  for (let index = 0; index < items.length; index += 5) {
    results.push(...await Promise.all(items.slice(index, index + 5).map((item, offset) => action(item, index + offset))));
  }
  return results;
}

const customers = await inBatches(names, async (name, index) => {
  const email = `account-${String(index + 1).padStart(2, '0')}@dabino-demo.example`;
  const result = await call(`/customers?q=${encodeURIComponent(email)}`);
  const existing = result.items.find(item => item.email === email);
  if (existing && existing.name !== name) throw new Error(`Unexpected demo customer at ${email}`);
  return existing ?? post('/customers', { name, email });
});

const deposits = await inBatches(customers, async ({ id }, index) => {
  await put(`/customers/${id}/statuses/${index >= 43 ? 'suspended' : 'active'}`);
  if (index % 5 !== 4) await put(`/customers/${id}/statuses/verified`);
  if (index % 8 === 5) await put(`/customers/${id}/statuses/flagged`);
  return post(`/customers/${id}/top-ups`, {
    amount: index % 9 === 8 ? 850 : 5000 + index * 173,
    note: 'Opening demo wallet credit',
  }, stableKey(`opening-${index}`));
});
const anchor = Date.parse(deposits[0].occurredAt);
console.log(`Prepared ${customers.length} fictional customer accounts.`);

async function advanceTo(minutes) {
  const { utcNow } = await call('/ops');
  const remaining = Math.round((anchor + minutes * 60_000 - Date.parse(utcNow)) / 60_000);
  if (remaining > 0) await post('/ops/clock', { minutes: remaining });
}

async function bill() {
  let total = 0;
  for (let pass = 0; pass < 10; pass++) {
    const { posted } = await post('/ops/billing');
    total += posted;
    if (posted === 0) return total;
  }
  throw new Error('Billing did not catch up within ten passes.');
}

async function createServer({ label, customer }) {
  return post('/servers', { name: label, customerId: customers[customer].id }, stableKey(label));
}

async function waitForServers(servers, state, accepted = []) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const detail = await inBatches(servers, ({ id }) => call(`/servers/${id}`));
    if (detail.every(({ server }) => server.status === state || accepted.includes(server.status))) return detail;
    await sleep(1200);
  }
  throw new Error(`Servers did not settle to ${state}. Check demo Operations for provider failures.`);
}

const workloads = ['web', 'worker', 'build', 'api', 'cache', 'batch', 'db', 'search', 'edge', 'queue', 'etl', 'report'];
const regions = ['teh', 'ams', 'fra'];
for (let wave = 0; wave < regions.length; wave++) {
  const start = wave * 600;
  await advanceTo(start);
  const archive = await inBatches(workloads, (workload, index) => createServer({
    label: `${regions[wave]}-${workload}-retired-${wave + 1}`,
    customer: wave * workloads.length + index + 14,
  }));
  await waitForServers(archive, 'provisioning', ['running', 'terminating', 'terminated']);
  await advanceTo(start + 2);
  await waitForServers(archive, 'running', ['terminating', 'terminated']);
  await advanceTo(start + 480);
  await inBatches(archive, ({ id }) => post(`/servers/${id}/terminate`));
  await waitForServers(archive, 'terminated');
  await bill();
  console.log(`Prepared ${archive.length} retired servers in ${regions[wave]}.`);
}

const fleetNames = [
  'atlas-checkout-prod', 'juniper-ingest-prod', 'cedar-reports-prod', 'nava-render-prod', 'orbit-routing-prod',
  'pebble-classroom', 'blueoak-media-edge', 'rivermark-catalog', 'citrine-notebooks', 'mehr-gateway',
  'lumen-publisher', 'harbor-telemetry', 'aster-ledger', 'northstar-booking', 'metric-warehouse',
  'nim-cron', 'slate-preview', 'firline-backup', 'aria-tiles', 'rook-matchmaking',
];
await advanceTo(1800);
const fleet = await inBatches(fleetNames, (label, customer) => createServer({ label, customer }));
await waitForServers(fleet, 'provisioning', ['running']);
await advanceTo(1802);
await waitForServers(fleet, 'running');

// Persist the transfer scenario through the product's versioned IP history.
const transfers = (await call('/ips')).slice(-6).map((ip, index) => ({
  ip, from: fleet[index * 2], to: fleet[index * 2 + 1], fromCustomer: customers[index * 2],
}));
if (transfers.length !== 6) throw new Error('The transfer scenario requires six IP addresses.');

async function assignTransfer({ ip, from }, target) {
  const inventory = await call('/ips');
  const current = inventory.find(item => item.id === ip.id);
  const history = await call(`/ips/${ip.id}/history`);
  if (history.some(item => item.serverId === target.id)) return;
  if (current.serverId !== (target.id === from.id ? null : from.id)) {
    throw new Error(`Demo transfer address ${ip.address} is already in use.`);
  }
  await put(`/ips/${ip.id}/assignment`, { serverId: target.id, expectedVersion: Number(current.version) });
}

for (const transfer of transfers) await assignTransfer(transfer, transfer.from);
await advanceTo(1822);
await bill();
for (const transfer of transfers) await assignTransfer(transfer, transfer.to);
await advanceTo(1910);
await bill();
const examples = await inBatches(transfers, async ({ ip, fromCustomer }, index) => {
  const ledger = await call(`/customers/${fromCustomer.id}/ledger`);
  const charge = ledger.find(entry => entry.resourceId === ip.id && entry.kind === 'ip_charge');
  if (!charge) throw new Error(`Missing the original charge for ${ip.address}.`);
  const replay = await call(`/ledger/${charge.id}/replay`);
  if (new Set(replay.timeline.hours.map(hour => hour.customerId)).size < 2) {
    throw new Error(`Missing the payer change for ${ip.address}.`);
  }
  return { charge, fromCustomer, index };
});

await advanceTo(4700);
const posted = await bill();
const refunds = await inBatches(examples, ({ charge, fromCustomer, index }) => post(`/customers/${fromCustomer.id}/refunds`, {
  originalEntryId: charge.id, amount: 3 + index,
  note: 'Demo service credit after reviewing this IP handoff. Open the original charge to inspect both payers.',
}, stableKey(`handoff-credit-${index}`)));
const overview = await call('/overview');
console.log(JSON.stringify({ counts: overview.counts, postedInFinalStep: posted,
  replay: new URL(`/billing/replay/${examples[0].charge.id}`, origin).href,
  refundReplay: new URL(`/billing/replay/${refunds[0].id}`, origin).href,
}, null, 2));

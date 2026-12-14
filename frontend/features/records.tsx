'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Feedback, Grid, Result, minor, submitForm, timestamp, useAction, useRead } from './common';
import { PageResult, ServerRow, ServerSearch } from './server-search';

export interface Customer { id: string; email: string; name: string; statuses: string[]; balance: string }
interface Ledger { id: string; amount: string; kind: string; occurredAt: string; note?: string; resourceId?: string }
interface Address { id: string; address: string; version: string; serverId?: string; serverName?: string; customerName?: string }
interface Assignment {
  id?: string; ipId: string; address: string; version: string; startsAt: string; endsAt?: string;
  serverId?: string; serverName?: string; customerName?: string;
}
interface Hour { resourceKind: string; price: string; hourStart: string; hourEnd: string; ledgerEntryId: string }
interface Operation { id: string; action: string; status: string; attempts: number; lastError?: string }

export function ServersPage({ manage }: { manage: boolean }) {
  const customers = useRead<PageResult<Customer>>('/customers?limit=100');
  const action = useAction();
  const requestKey = useRef<string | undefined>(undefined);
  const router = useRouter();

  return <>
    <h1>Servers</h1>
    {manage && <details className="card"><summary>Create a server</summary>
      <form className="filters" onChange={() => { requestKey.current = undefined; }} onSubmit={event => submitForm(event, data => {
        requestKey.current ??= crypto.randomUUID();
        action.mutate({ path: '/servers', body: { name: data.get('name'), customerId: data.get('customer') }, key: requestKey.current },
          { onSuccess: response => { requestKey.current = undefined; if (response?.id) router.push(`/servers/${response.id}`); } });
      })}>
        <label>Server name <input name="name" required maxLength={120} /></label>
        <label>Customer <select name="customer" required defaultValue=""><option value="">Select customer</option>
          {customers.data?.items.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select></label>
        <button disabled={action.isPending}>Create server</button>
      </form><Feedback action={action} />
    </details>}
    <div className="card"><ServerSearch customers={customers.data?.items ?? []} /></div>
  </>;
}

export function CustomersPage({ manage }: { manage: boolean }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = useRead<PageResult<Customer>>(`/customers?q=${encodeURIComponent(search)}&page=${page}`);
  const action = useAction();
  return <>
    <h1>Customers</h1>
    {manage && <details className="card"><summary>Create a customer</summary>
      <form className="filters" onSubmit={e => submitForm(e, data => action.mutate({ path: '/customers', body: { name: data.get('name'), email: data.get('email') } }))}>
        <label>Name <input name="name" required maxLength={120} /></label>
        <label>Email <input name="email" type="email" required maxLength={254} /></label>
        <button disabled={action.isPending}>Create customer</button>
      </form><Feedback action={action} />
    </details>}
    <div className="card">
      <form className="filters" onSubmit={e => submitForm(e, data => { setSearch(String(data.get('q'))); setPage(1); })}>
        <label>Search customers <input name="q" maxLength={120} /></label><button>Search</button>
      </form>
      <Result query={query}>{result => <>
        <Grid headers={['Customer', 'Email', 'Statuses']} empty="No matching customers." rows={result.items.map(customer => [
          <Link key={customer.id} href={`/customers/${customer.id}`}>{customer.name}</Link>, customer.email, customer.statuses.join(', ') || '—',
        ])} />
        <div className="pagination"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>{result.total} results</span>
          <button disabled={page * result.limit >= result.total} onClick={() => setPage(page + 1)}>Next</button></div>
      </>}</Result>
    </div>
  </>;
}

function Payment({ id, entries, refund }: { id: string; entries: Ledger[]; refund: boolean }) {
  const action = useAction();
  const key = useRef<string | undefined>(undefined);
  return <form className="filters" onChange={() => { key.current = undefined; }} onSubmit={e => submitForm(e, data => {
    key.current ??= crypto.randomUUID();
    action.mutate({ path: `/customers/${id}/${refund ? 'refunds' : 'top-ups'}`, key: key.current,
      body: { amount: String(data.get('amount')), originalEntryId: data.get('original') || null, note: data.get('note') || null },
    }, { onSuccess: () => { key.current = undefined; } });
  })}>
    {refund && <label>Charge <select name="original" required defaultValue=""><option value="">Select charge</option>
      {entries.filter(entry => entry.kind.endsWith('_charge')).map(entry => <option key={entry.id} value={entry.id}>
        {entry.kind.replace('_', ' ')} · {minor(entry.amount)} · {timestamp(entry.occurredAt)}
      </option>)}</select></label>}
    <label>Amount in cents <input name="amount" inputMode="numeric" pattern="[1-9][0-9]{0,18}" required /></label>
    <label>Note <input name="note" maxLength={300} /></label>
    <button disabled={action.isPending}>{refund ? 'Issue refund' : 'Top up'}</button><Feedback action={action} />
  </form>;
}

export function CustomerPage({ id, manage, owner }: { id: string; manage: boolean; owner: boolean }) {
  const query = useRead<Customer>(`/customers/${id}`);
  const ledger = useRead<Ledger[]>(`/customers/${id}/ledger`);
  const servers = useRead<PageResult<ServerRow>>(`/servers?customerId=${id}&limit=100`);
  const action = useAction();
  return <Result query={query}>{customer => <>
    <p><Link href="/customers">‹ Customers</Link></p><h1>{customer.name}</h1><p className="muted">{customer.email}</p>
    <section className="card"><h2>Wallet</h2><p className="balance">{minor(customer.balance)}</p>
      {owner && <><details><summary>Top up wallet</summary><Payment id={id} entries={[]} refund={false} /></details>
        <details><summary>Refund a charge</summary><Payment id={id} entries={ledger.data ?? []} refund /></details></>}
    </section>
    <section className="card"><h2>Customer statuses</h2><p>{customer.statuses.join(', ') || 'No assigned statuses.'}</p>
      {manage && <div className="cluster">{['active', 'verified', 'flagged', 'suspended'].map(status => {
        const exists = customer.statuses.includes(status);
        return <button key={status} disabled={action.isPending} onClick={() => action.mutate({ path: `/customers/${id}/statuses/${status}`, method: exists ? 'DELETE' : 'PUT' })}>
          {exists ? 'Remove' : 'Add'} {status}</button>;
      })}</div>}<Feedback action={action} />
    </section>
    <section className="card"><h2>Money movements</h2><Result query={ledger}>{entries =>
      <Grid headers={['Type', 'Amount', 'Time (UTC)', 'Note']} empty="No wallet entries." rows={entries.map(entry => [
        entry.kind.replace('_', ' '), minor(entry.amount), timestamp(entry.occurredAt), entry.note || '—',
      ])} />}</Result></section>
    <section className="card"><h2>Servers</h2><Result query={servers}>{result =>
      <Grid headers={['Name', 'Status']} empty="This customer has no servers." rows={result.items.map(server => [
        <Link key={server.id} href={`/servers/${server.id}`}>{server.name}</Link>, server.status,
      ])} />}</Result></section>
  </>}</Result>;
}

export function ServerPage({ id, manage }: { id: string; manage: boolean }) {
  const query = useRead<{ server: ServerRow; assignments: Assignment[]; billing: Hour[]; operations: Operation[] }>(`/servers/${id}`, 2500);
  const action = useAction();
  return <Result query={query}>{detail => <>
    <p><Link href="/servers">‹ Servers</Link></p><h1>{detail.server.name}</h1>
    <section className="card"><h2>Lifecycle</h2><dl className="cluster">
      <div><dt>Customer</dt><dd><Link href={`/customers/${detail.server.customerId}`}>{detail.server.customerName}</Link></dd></div>
      <div><dt>Status</dt><dd><span className="status" data-status={detail.server.status}>{detail.server.status}</span></dd></div>
      <div><dt>Running (UTC)</dt><dd>{timestamp(detail.server.runningAt)}</dd></div>
      <div><dt>Stopped (UTC)</dt><dd>{timestamp(detail.server.stoppedAt)}</dd></div>
    </dl>
    {manage && detail.server.desiredStatus === 'running' && <button className="danger" disabled={action.isPending}
      onClick={() => { if (window.confirm(`Terminate ${detail.server.name}?`)) action.mutate({ path: `/servers/${id}/terminate` }); }}>Terminate server</button>}
    <Feedback action={action} /></section>
    <section className="card"><h2>IP assignments</h2>
      {manage && detail.server.status === 'running' && <div className="cluster"><button disabled={action.isPending}
        onClick={() => action.mutate({ path: `/servers/${id}/ips` })}>Allocate extra IP</button><Link href="/ips">Move or release IP</Link></div>}
      <Grid headers={['Address', 'Assigned (UTC)', 'Released (UTC)']} empty="No IP assignments." rows={detail.assignments.map(item => [
        <Link key={item.ipId} href={`/ips?ip=${item.ipId}`}>{item.address}</Link>, timestamp(item.startsAt), item.endsAt ? timestamp(item.endsAt) : 'Current',
      ])} />
    </section>
    <section className="card"><h2>Billing history</h2><Grid headers={['Resource', 'Price', 'Start (UTC)', 'End (UTC)']}
      empty="No usage charges." rows={detail.billing.map(item => [item.resourceKind, minor(item.price), timestamp(item.hourStart), timestamp(item.hourEnd)])} /></section>
    <section className="card"><h2>Infrastructure operations</h2><Grid headers={['Action', 'Status', 'Attempts', 'Latest error']}
      empty="No infrastructure operations." rows={detail.operations.map(item => [item.action, item.status, item.attempts, item.lastError ?? '—'])} /></section>
  </>}</Result>;
}

function Transfer({ ip, servers }: { ip: Address; servers: ServerRow[] }) {
  const action = useAction();
  return <form className="inline-form" onSubmit={e => submitForm(e, data => action.mutate({ path: `/ips/${ip.id}/assignment`, method: 'PUT',
    body: { serverId: data.get('destination') || null, expectedVersion: ip.version },
  }))}>
    <label>Destination for {ip.address} <select name="destination" defaultValue=""><option value="">Return to pool</option>
      {servers.filter(server => server.id !== ip.serverId).map(server => <option key={server.id} value={server.id}>{server.name} · {server.customerName}</option>)}
    </select></label><button disabled={action.isPending}>Apply</button><Feedback action={action} />
  </form>;
}

export function IpPool({ manage, selected }: { manage: boolean; selected: string | null }) {
  const addresses = useRead<Address[]>('/ips');
  const servers = useRead<PageResult<ServerRow>>('/servers?status=running&limit=100');
  return <><h1>IP pool</h1>
    <p className="muted">A transfer keeps the current purchased hour with its original payer. The new payer starts with the next billable hour.</p>
    {selected && <section className="card"><h2>Assignment history</h2><IpHistory id={selected} /></section>}
    <section className="card"><Result query={addresses}>{items => <Grid headers={['Address', 'Server', 'Customer', ...(manage ? ['Assignment'] : [])]}
      empty="No IPs in the pool." rows={items.map(ip => [
        <Link key={ip.id} href={`/ips?ip=${ip.id}`}>{ip.address}</Link>, ip.serverName ?? 'Available', ip.customerName ?? '—',
        ...(manage ? [<Transfer key={`${ip.id}-${ip.version}`} ip={ip} servers={servers.data?.items ?? []} />] : []),
      ])} />}</Result></section>
  </>;
}

function IpHistory({ id }: { id: string }) {
  const history = useRead<Assignment[]>(`/ips/${id}/history`);
  return <Result query={history}>{rows => <Grid headers={['Server', 'Customer', 'Assigned (UTC)', 'Released (UTC)', 'Version']}
    empty="This IP has no assignment history." rows={rows.map(row => [row.serverName, row.customerName, timestamp(row.startsAt), timestamp(row.endsAt), row.version])} />}</Result>;
}

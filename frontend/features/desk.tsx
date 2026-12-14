'use client';

import { QueryClient, QueryClientProvider, useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ApiError, mutate } from '../lib/api';
import { Feedback, Grid, Result, minor, submitForm, timestamp, useAction, useRead } from './common';
import { CustomerPage, CustomersPage, IpPool, ServerPage, ServersPage } from './records';

interface Session { username: string; role: 'Owner' | 'Support' | 'Viewer' }
interface DashboardData {
  counts: Record<'customers' | 'running' | 'terminated' | 'allocated' | 'available' | 'pending' | 'uncertain', number>;
  activity: { id: string; customerName: string; amount: string; kind: string; occurredAt: string }[];
}
interface OperationsData {
  utcNow: string;
  isSimulated: boolean;
  controlsEnabled: boolean;
  operations: { serverId: string; action: string; status: string; attempts: number; lastError?: string }[];
  failures: { resourceKind: string; resourceId: string; reason: string; retryAt: string }[];
}

const navigation = [['/', 'Overview'], ['/servers', 'Servers'], ['/customers', 'Customers'], ['/ips', 'IP pool'], ['/operations', 'Operations']];

export function Desk() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 1500 } } }));
  return <QueryClientProvider client={client}><Workspace /></QueryClientProvider>;
}

function Workspace() {
  const page = usePathname();
  const params = useSearchParams();
  const session = useRead<Session>('/auth/me');
  const client = useQueryClient();
  const router = useRouter();
  const signOut = useMutation({ mutationFn: () => mutate('/auth/logout', 'POST'), onSuccess: () => {
    client.removeQueries({ predicate: query => query.queryKey[0] !== '/auth/me' });
    void client.resetQueries({ queryKey: ['/auth/me'], exact: true });
    router.replace('/');
  } });

  if (session.isPending) return <p role="status" className="splash">Loading workspace…</p>;
  if (session.error instanceof ApiError && session.error.status === 401) return <Login />;
  if (session.error || !session.data) return <p role="alert" className="splash">Could not load the workspace. <button onClick={() => session.refetch()}>Retry</button></p>;

  const owner = session.data.role === 'Owner';
  const manage = session.data.role !== 'Viewer';
  const [, section, id] = page.split('/');
  let content;
  if (section === 'servers') content = id ? <ServerPage id={id} manage={manage} /> : <ServersPage manage={manage} />;
  else if (section === 'customers') content = id ? <CustomerPage id={id} manage={manage} owner={owner} /> : <CustomersPage manage={manage} />;
  else if (section === 'ips') content = <IpPool manage={manage} selected={params.get('ip')} />;
  else if (section === 'operations' && owner) content = <Operations />;
  else if (!section) content = <Dashboard />;
  else content = <><h1>Page unavailable</h1><Link href="/">Go to overview</Link></>;

  return <div className="workspace">
    <a className="skip" href="#main-content">Skip to content</a>
    <aside className="nav-pane">
      <Link href="/" className="brand"><span className="brand-icon" aria-hidden="true">M</span><span>Mini-Cloud<small>Billing Desk</small></span></Link>
      <nav aria-label="Workspace">{navigation.filter(([href]) => owner || href !== '/operations').map(([href, label]) => {
        const active = href === '/' ? page === href : page === href || page.startsWith(`${href}/`);
        return <Link key={href} href={href} aria-current={active ? 'page' : undefined}>{label}</Link>;
      })}</nav>
      <div className="session"><strong>{session.data.username}</strong><span>{session.data.role}</span>
        <button onClick={() => signOut.mutate()} disabled={signOut.isPending}>Sign out</button>
        {signOut.error && <span role="alert">{signOut.error.message}</span>}</div>
    </aside>
    <main id="main-content">{content}</main>
  </div>;
}

function Login() {
  const config = useRead<{ demo: boolean }>('/auth/config');
  const client = useQueryClient();
  const login = useMutation({ mutationFn: (input: { username: string; password: string }) => mutate<Session>('/auth/login', 'POST', input),
    onSuccess: session => client.setQueryData(['/auth/me'], session) });
  return <main className="login-screen" id="main-content"><div className="card login-card">
    <span className="brand-icon" aria-hidden="true">M</span><h1>Mini-Cloud Billing Desk</h1>
    <form onSubmit={event => submitForm(event, data => login.mutate({ username: String(data.get('username')), password: String(data.get('password')) }))}>
      <label>Username <input name="username" autoComplete="username" required /></label>
      <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
      <button disabled={login.isPending}>Sign in</button>{login.error && <p role="alert">{login.error.message}</p>}
    </form>
    {config.data?.demo && <details><summary>Local demo accounts</summary>
      <p>owner, support, viewer. Password template <code>Local-Role-Desk-2026!</code> with the capitalized role.</p>
    </details>}
  </div></main>;
}

function Dashboard() {
  const data = useRead<DashboardData>('/overview', 15000);
  const metrics = { customers: 'Customers', running: 'Running servers', terminated: 'Terminated servers',
    allocated: 'Allocated IPs', available: 'Available IPs', pending: 'Pending operations', uncertain: 'Uncertain operations' } as const;
  return <><h1>Overview</h1><Result query={data}>{overview => <>
    <div className="metrics">{Object.entries(metrics).map(([key, label]) => <div className="card metric" key={key}>
      <span>{label}</span><strong>{overview.counts[key as keyof typeof metrics]}</strong>
    </div>)}</div>
    <section className="card"><h2>Recent billing activity</h2><Grid headers={['Customer', 'Movement', 'Amount', 'Time (UTC)']}
      empty="No billing activity yet." rows={overview.activity.map(entry => [entry.customerName, entry.kind.replaceAll('_', ' '), minor(entry.amount), timestamp(entry.occurredAt)])} />
    </section>
  </>}</Result></>;
}

function Operations() {
  const query = useRead<OperationsData>('/ops', 3000);
  const action = useAction();
  return <><h1>Operations</h1><Result query={query}>{state => <>
    <section className="card"><h2>Application clock</h2><p>{timestamp(state.utcNow)} UTC · {state.isSimulated ? 'Simulated' : 'Real time'}</p>
      {state.isSimulated && state.controlsEnabled && <form className="filters" onSubmit={e => submitForm(e, data => action.mutate({
        path: '/ops/clock', body: { minutes: Number(data.get('minutes')) * Number(data.get('unit')) },
      }))}>
        <label>Advance by <input name="minutes" type="number" min="1" required defaultValue="1" /></label>
        <label>Unit <select name="unit"><option value="1">Minutes</option><option value="60">Hours</option><option value="1440">Days</option></select></label>
        <button disabled={action.isPending}>Advance clock</button>
      </form>}
      <div className="cluster"><button disabled={action.isPending} onClick={() => action.mutate({ path: '/ops/billing' })}>Run billing</button>
        <button disabled={action.isPending} onClick={() => action.mutate({ path: '/ops/reconcile' })}>Run reconciliation</button></div>
      <Feedback action={action} />
    </section>
    {state.controlsEnabled && <section className="card"><h2>Provider failure injection</h2>
      <form className="filters" onSubmit={e => submitForm(e, data => action.mutate({ path: '/ops/faults', method: 'PUT', body: {
        beforeRate: Number(data.get('before')), afterRate: Number(data.get('after')), latencySeconds: Number(data.get('latency')),
        nextFailure: data.get('next') || null,
      } }))}>
        <label>Before-apply probability <input name="before" type="number" min="0" max="1" step="0.01" defaultValue="0" /></label>
        <label>After-apply probability <input name="after" type="number" min="0" max="1" step="0.01" defaultValue="0" /></label>
        <label>Response latency (seconds) <input name="latency" type="number" min="0" max="30" step="0.1" defaultValue="0" /></label>
        <label>Next operation <select name="next"><option value="">Use probabilities</option><option value="before">Fail before applying</option><option value="after">Fail after applying</option></select></label>
        <button disabled={action.isPending}>Set failure behavior</button>
      </form>
    </section>}
    <section className="card"><h2>Pending provider operations</h2><Grid headers={['Server', 'Action', 'Status', 'Attempts', 'Error']}
      empty="No pending operations." rows={state.operations.map(row => [<Link key={row.serverId} href={`/servers/${row.serverId}`}>{row.serverId}</Link>, row.action, row.status, row.attempts, row.lastError ?? '—'])} /></section>
    <section className="card"><h2>Failed billing items</h2><Grid headers={['Resource', 'ID', 'Reason', 'Retry (UTC)']}
      empty="No failed billing items." rows={state.failures.map(row => [row.resourceKind, row.resourceId, row.reason, timestamp(row.retryAt)])} /></section>
  </>}</Result></>;
}

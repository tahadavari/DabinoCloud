'use client';

import { QueryClient, QueryClientProvider, useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronDown, ChevronRight, Clock3, Cloud, Eye, EyeOff,
  LayoutDashboard, LogOut, Network, Server, SlidersHorizontal, Users, Wallet, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ApiError, mutate } from '../lib/api';
import { ActionButton, ErrorState, Grid, IconTile, Loading, PageHeading, Panel, Result, minor, submitForm, timestamp, useRead } from './common';
import { Operations } from './operations';
import { IpPool } from './ips';
import { CustomerPage, CustomersPage, ServerPage, ServersPage } from './records';
import { BillingReplay, ReplayLink } from './replay';

interface Session { username: string; role: 'Owner' | 'Support' | 'Viewer' }
interface DashboardData {
  counts: Record<'customers' | 'running' | 'terminated' | 'allocated' | 'available' | 'pending' | 'uncertain', number>;
  activity: { id: string; customerName: string; amount: string; kind: string; occurredAt: string }[];
}

const navigation = [
  { href: '/', label: 'Overview', icon: LayoutDashboard },
  { href: '/servers', label: 'Servers', icon: Server },
  { href: '/customers', label: 'Customers', icon: Users },
  { href: '/ips', label: 'IP pool', icon: Network },
  { href: '/operations', label: 'Operations', icon: SlidersHorizontal },
];

export function Desk() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 1500 } } }));
  return <QueryClientProvider client={client}><Workspace /></QueryClientProvider>;
}

function Brand() {
  return <Link href="/" className="brand">
    <span className="brand-mark" aria-hidden="true"><Cloud size={22} strokeWidth={2.2} /></span>
    <span className="brand-name">Mini-Cloud<small>Billing Desk</small></span>
  </Link>;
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

  if (session.isPending) return <div className="startup"><Loading label="Loading workspace…" /></div>;
  if (session.error instanceof ApiError && session.error.status === 401) return <Login />;
  if (session.error || !session.data) return <div className="startup"><ErrorState title="Could not load the workspace"
    error={session.error ?? new Error('Session unavailable.')} retry={session.refetch} /></div>;

  const { username, role } = session.data;
  const owner = role === 'Owner';
  const manage = role !== 'Viewer';
  const [, section, id, replayEntryId] = page.split('/');
  const replay = section === 'billing' && id === 'replay' && replayEntryId;
  const items = navigation.filter(item => owner || item.href !== '/operations');
  const active = items.find(item => item.href === '/' ? page === '/' : page === item.href || page.startsWith(`${item.href}/`));
  let content: ReactNode;
  if (section === 'servers') content = id ? <ServerPage key={id} id={id} manage={manage} /> : <ServersPage manage={manage} />;
  else if (section === 'customers') content = id ? <CustomerPage key={id} id={id} manage={manage} owner={owner} /> : <CustomersPage manage={manage} />;
  else if (section === 'ips') content = <IpPool manage={manage} selected={params.get('ip')} />;
  else if (replay) content = <BillingReplay key={page} id={replay} />;
  else if (section === 'operations' && owner) content = <Operations />;
  else if (!section) content = <Dashboard owner={owner} />;
  else content = <PageHeading title="Page unavailable" actions={<Link className="button secondary" href="/">Go to overview</Link>} />;

  const logoutButton = <ActionButton className="button ghost icon-button" aria-label="Sign out" title="Sign out"
    busy={signOut.isPending} onClick={() => signOut.mutate()}>{!signOut.isPending && <LogOut size={18} />}</ActionButton>;

  return <div className="workspace">
    <a className="skip" href="#main-content">Skip to content</a>
    <aside className="sidebar">
      <div className="sidebar-brand"><Brand /></div>
      <nav aria-label="Workspace" className="workspace-nav">
        {items.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={active?.href === href ? 'page' : undefined}>
          <Icon size={19} strokeWidth={1.9} aria-hidden="true" /><span>{label}</span>
        </Link>)}
      </nav>
      <div className="sidebar-account">
        <span className="avatar" aria-hidden="true">{username.slice(0, 2).toUpperCase()}</span>
        <span className="account-name"><strong>{username}</strong><small>{role}</small></span>{logoutButton}
      </div>
    </aside>
    <div className="workspace-body">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-brand"><Brand /></div>
          <div className="workspace-crumb"><span>Workspace</span><ChevronRight size={14} aria-hidden="true" />
            {active && id ? <Link href={active.href}>{active.label}</Link> : <strong>{active?.label ?? (replay ? 'Billing Replay' : 'Page unavailable')}</strong>}</div>
          <div className="topbar-right"><span className="timezone" title="All times are shown in UTC"><Clock3 size={15} /> UTC</span>
            <div className="mobile-account"><span className="mobile-role">{role}</span>{logoutButton}</div>
          </div>
        </div>
      </header>
      <main id="main-content" className="main-content" tabIndex={-1}>
        {signOut.error && <p role="alert" className="feedback error">{signOut.error.message}</p>}
        {content}
      </main>
    </div>
  </div>;
}

const demoRoles = ['Owner', 'Support', 'Viewer'] as const;

function Login() {
  const config = useRead<{ demo: boolean }>('/auth/config');
  const client = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const login = useMutation({ mutationFn: (input: { username: string; password: string }) => mutate<Session>('/auth/login', 'POST', input),
    onSuccess: session => client.setQueryData(['/auth/me'], session) });

  return <main className="login-page" id="main-content">
    <div className="login-workspace">
      <Brand />
      <div className="login-form-area">
        <h1>Sign in</h1><p>Access your cloud billing workspace.</p>
        <form className="form-stack" onSubmit={event => submitForm(event, () => login.mutate({ username, password }))}>
          <label>Username<input name="username" autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required /></label>
          <label htmlFor="login-password">Password</label>
          <div className="password-control">
            <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
              value={password} onChange={event => setPassword(event.target.value)} required />
            <button type="button" className="button ghost icon-button" aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
          {login.error && <p role="alert" className="feedback error">{login.error.message}</p>}
          <ActionButton busy={login.isPending}>Sign in <ArrowRight size={17} /></ActionButton>
        </form>
        {config.data?.demo && <details className="demo-accounts">
          <summary>Use a demo account <ChevronDown size={16} aria-hidden="true" /></summary>
          <div className="demo-roles">{demoRoles.map(role => <button disabled={login.isPending} className="button secondary" key={role} onClick={() => {
            setUsername(role.toLowerCase()); setPassword(`Local-${role}-Desk-2026!`); login.reset();
          }}>{role}</button>)}</div>
        </details>}
      </div>
    </div>
    <aside className="login-aside" aria-hidden="true">
      <div className="login-diagram"><span className="diagram-main"><Cloud size={48} strokeWidth={1.4} /></span>
        <span className="diagram-node"><Server size={25} /></span><span className="diagram-node"><Network size={25} /></span>
        <span className="diagram-node"><Wallet size={25} /></span></div>
    </aside>
  </main>;
}

function Metric({ icon, label, value, href, tone }: { icon: LucideIcon; label: string; value: number; href?: string; tone: string }) {
  const content = <><IconTile icon={icon} tone={tone} /><div className="metric-data"><span>{label}</span><strong>{value.toLocaleString()}</strong></div>
    {href && <ChevronRight className="metric-arrow" size={17} aria-hidden="true" />}</>;
  return href ? <Link className="panel metric" href={href}>{content}</Link> : <div className="panel metric">{content}</div>;
}

function Dashboard({ owner }: { owner: boolean }) {
  const data = useRead<DashboardData>('/overview', 15000);
  const review = owner ? '/operations' : undefined;

  return <>
    <PageHeading title="Overview" description="Monitor your server fleet, IP capacity, and recent billing activity." />
    <Result query={data} loading="Loading overview…">{({ counts, activity }) => {
      const capacity = counts.allocated + counts.available;
      const utilized = capacity ? Math.round(counts.allocated * 100 / capacity) : 0;
      return <div className="page-stack">
        <div className="overview-feature">
          <section className="fleet-hero" aria-labelledby="fleet-heading">
            <div className="fleet-art" aria-hidden="true"><span /><span /><span /><span /><Server size={47} strokeWidth={1.35} /></div>
            <div className="fleet-content">
              <div className="fleet-heading"><IconTile icon={Server} /><h2 id="fleet-heading">Server fleet</h2></div>
              <div className="fleet-number"><strong>{counts.running.toLocaleString()}</strong><span>Running servers</span></div>
              <div className="fleet-meta"><span>{counts.terminated.toLocaleString()} terminated</span><Link href="/servers" className="fleet-link">View servers <ArrowUpRight size={16} /></Link></div>
            </div>
          </section>
          <section className="panel capacity" aria-labelledby="capacity-heading">
            <div className="capacity-heading"><IconTile icon={Network} tone="blue" /><h2 id="capacity-heading">IP capacity</h2></div>
            <div className="capacity-body">
              <div className="capacity-ring" style={{ backgroundImage: `conic-gradient(var(--accent) ${utilized}%, var(--track) 0)` }} aria-hidden="true"><span>{utilized}%</span></div>
              <dl><div><dt>Allocated</dt><dd>{counts.allocated.toLocaleString()} / {capacity.toLocaleString()}</dd></div>
                <div><dt>Available IPs</dt><dd>{counts.available.toLocaleString()}</dd></div></dl>
            </div>
            <Link className="section-link" href="/ips">View IP pool <ArrowRight size={16} /></Link>
          </section>
        </div>
        <div className="metric-grid">
          <Metric icon={Users} label="Customers" value={counts.customers} href="/customers" tone="blue" />
          <Metric icon={Activity} label="Pending operations" value={counts.pending} href={review} tone="purple" />
          <Metric icon={Clock3} label="Uncertain operations" value={counts.uncertain} href={review} tone="amber" />
        </div>
        <Panel title="Recent billing activity" description="Latest wallet movements across all customers." className="table-panel">
          <Grid headers={['Customer', 'Movement', 'Amount', 'Time (UTC)', 'Evidence']} empty="No billing activity yet."
            rows={activity.map(entry => {
              const debit = entry.amount.startsWith('-');
              return [entry.customerName, <span key={entry.id} className="movement"><IconTile icon={debit ? ArrowUpRight : ArrowDownLeft} tone={debit ? 'neutral' : 'green'} />{entry.kind.replaceAll('_', ' ')}</span>,
                <span key="amount" className={debit ? 'amount' : 'amount credit'}>{minor(entry.amount)}</span>, timestamp(entry.occurredAt), <ReplayLink key="replay" id={entry.id} />];
            })} />
        </Panel>
      </div>;
    }}</Result>
  </>;
}

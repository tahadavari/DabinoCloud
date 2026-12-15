'use client';

import { useLocale } from '../lib/locale';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Network, Plus, Search, Server, Users, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useRef, useState } from 'react';
import { ActionButton, Dialog, Feedback, Grid, IconTile, PageHeading, Pagination, Panel, Result, Status,
  minor, submitForm, timestamp, useAction, useRead } from './common';
import { type PageResult, type ServerRow, ServerSearch } from './server-search';
import { ReplayLink } from './replay';

interface Customer { id: string; email: string; name: string; statuses: string[]; balance: string }
interface Ledger { id: string; amount: string; kind: string; occurredAt: string; note?: string }
interface Assignment { ipId: string; address: string; version: string; startsAt: string; endsAt?: string }
interface Hour { resourceKind: string; price: string; hourStart: string; hourEnd: string; ledgerEntryId: string }
interface Operation { id: string; action: string; status: string; attempts: number; lastError?: string }

export function ServersPage({ manage }: { manage: boolean }) {
  const { t } = useLocale();
  const customers = useRead<PageResult<Customer>>('/customers?limit=100');
  const [create, setCreate] = useState(false);
  return <>
    <PageHeading title={t("Servers")} description={t("Provision, find, and inspect cloud servers.")}
      actions={manage && <button className="button primary" onClick={() => setCreate(true)}><Plus size={18} />{t("Create server")}</button>} />
    <Panel title={t("Server inventory")} className="table-panel"><ServerSearch customers={customers.data?.items ?? []} /></Panel>
    {create && <CreateServer close={() => setCreate(false)} />}
  </>;
}

function CreateServer({ close }: { close: () => void }) {
  const { t } = useLocale();
  const action = useAction();
  const key = useRef<string | undefined>(undefined);
  const router = useRouter();
  const [customerSearch, setCustomerSearch] = useState('');
  const deferred = useDeferredValue(customerSearch.trim());
  const customers = useRead<PageResult<Customer>>(`/customers?limit=20&q=${encodeURIComponent(deferred)}`);
  const available = customers.data?.items ?? [];
  return <Dialog title={t("Create server")} description={t("A primary IP is reserved automatically when you submit.")} close={close} busy={action.isPending}>
    <form className="dialog-form form-stack" onChange={event => {
      if (event.target instanceof HTMLElement && event.target.id !== 'create-customer-search') key.current = undefined;
    }} onSubmit={event => submitForm(event, data => {
      key.current ??= crypto.randomUUID();
      action.mutate({ path: '/servers', body: { name: data.get('name'), customerId: data.get('customer') }, key: key.current },
        { onSuccess: response => { close(); if (response?.id) router.push(`/servers/${response.id}`); } });
    })}>
      <label>{t("Server name")}<input name="name" required maxLength={120} placeholder={t("e.g. web-production")} /></label>
      <label>{t("Find a customer")}<input id="create-customer-search" type="search" maxLength={120} placeholder={t("Name or email")}
        value={customerSearch} onChange={event => setCustomerSearch(event.target.value)} /></label>
      <label>{t("Customer")}<select key={deferred} name="customer" defaultValue="" required disabled={available.length === 0}>
        <option value="">{customers.isPending ? t("Finding customers…") : t("Select a customer")}</option>
        {available.map(customer => <option key={customer.id} value={customer.id}>{customer.name} · {customer.email}</option>)}
      </select></label>
      {customers.error && <p className="feedback error" role="alert">{t(customers.error.message)} <button type="button" className="button secondary" onClick={() => customers.refetch()}>{t("Retry")}</button></p>}
      {customers.data && available.length === 0 && <p className="field-hint">{deferred ? t("No matching customers.") : t("Create a customer before provisioning a server.")}</p>}
      <Feedback action={action} />
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={action.isPending} onClick={close}>{t("Cancel")}</button>
        <ActionButton busy={action.isPending} disabled={!available.length || customerSearch.trim() !== deferred}>{t("Create server")}</ActionButton></div>
    </form>
  </Dialog>;
}

export function CustomersPage({ manage }: { manage: boolean }) {
  const { t } = useLocale();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [create, setCreate] = useState(false);
  const query = useRead<PageResult<Customer>>(`/customers?q=${encodeURIComponent(search)}&page=${page}`);
  return <>
    <PageHeading title={t("Customers")} description={t("Find customer accounts, wallet balances, and assigned statuses.")}
      actions={manage && <button className="button primary" onClick={() => setCreate(true)}><Plus size={18} />{t("Create customer")}</button>} />
    <Panel title={t("Customer directory")} className="table-panel">
      <form className="form-grid search-toolbar" key={search} onSubmit={event => submitForm(event, data => { setSearch(String(data.get('q')).trim()); setPage(1); })}>
        <label>{t("Search customers")}<span className="input-icon"><Search size={17} aria-hidden="true" /><input name="q" type="search" placeholder={t("Name or email")} maxLength={120} defaultValue={search} /></span></label>
        <button className="button secondary">{t("Search")}</button>
        {search && <button type="button" className="button ghost" onClick={() => { setSearch(''); setPage(1); }}>{t("Clear")}</button>}
      </form>
      <Result query={query} loading={t("Loading customers…")}>{result => <>
        <Grid headers={[t("Customer"), t("Email address"), t("Statuses")]} empty={search ? t("No matching customers.") : t("No customers yet.")} rows={result.items.map(customer => [
          <Link className="resource-link" key={customer.id} href={`/customers/${customer.id}`}><IconTile icon={Users} /><strong>{customer.name}</strong></Link>,
          customer.email, <StatusGroup key="status" statuses={customer.statuses} />,
        ])} />
        {(result.total > 0 || result.page > 1) && <Pagination {...result} onPage={setPage} />}
      </>}</Result>
    </Panel>
    {create && <CreateCustomer close={() => setCreate(false)} />}
  </>;
}

function CreateCustomer({ close }: { close: () => void }) {
  const { t } = useLocale();
  const action = useAction();
  const router = useRouter();
  return <Dialog title={t("Create customer")} close={close} busy={action.isPending}>
    <form className="dialog-form form-stack" onSubmit={event => submitForm(event, data => action.mutate({
      path: '/customers', body: { name: data.get('name'), email: data.get('email') },
    }, { onSuccess: response => { close(); if (response?.id) router.push(`/customers/${response.id}`); } }))}>
      <label>{t("Name")}<input name="name" autoComplete="name" required maxLength={120} /></label>
      <label>{t("Email address")}<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <Feedback action={action} />
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={action.isPending} onClick={close}>{t("Cancel")}</button>
        <ActionButton busy={action.isPending}>{t("Create customer")}</ActionButton></div>
    </form>
  </Dialog>;
}

const customerStatuses = ['active', 'verified', 'flagged', 'suspended'];

function StatusGroup({ statuses }: { statuses: string[] }) {
  const { t } = useLocale();
  return statuses.length ? <div className="status-group">{statuses.map(value => <Status key={value} value={value} />)}</div> : <span className="muted">{t("None")}</span>;
}

function CustomerStatuses({ customer, manage }: { customer: Customer; manage: boolean }) {
  const { t } = useLocale();
  const action = useAction();
  return <Panel title={t("Customer statuses")}>
    <div className="panel-body form-stack">
      {manage ? <div className="status-group">{customerStatuses.map(status => {
        const exists = customer.statuses.includes(status);
        return <button className="button status-button" key={status} aria-pressed={exists} disabled={action.isPending}
          onClick={() => action.mutate({ path: `/customers/${customer.id}/statuses/${status}`, method: exists ? 'DELETE' : 'PUT' })}>{t(status)}</button>;
      })}</div> : <StatusGroup statuses={customer.statuses} />}
      <Feedback action={action} success={t("Customer statuses updated.")} />
    </div>
  </Panel>;
}

function Payment({ id, entries, refund, close, onSuccess }: { id: string; entries: Ledger[]; refund: boolean; close: () => void; onSuccess: () => void }) {
  const { t } = useLocale();
  const action = useAction();
  const key = useRef<string | undefined>(undefined);
  const [amountError, setAmountError] = useState('');
  const title = refund ? t("Refund a charge") : t("Top up wallet");
  return <Dialog title={title} description={refund ? t("The refund is recorded as a credit against the original charge.") : t("The top-up is recorded as a credit to this wallet.")}
    close={close} busy={action.isPending}>
    <form className="dialog-form form-stack" onChange={() => { key.current = undefined; setAmountError(''); }} onSubmit={event => submitForm(event, data => {
      const [dollars, cents = ''] = String(data.get('amount')).split('.');
      const amount = BigInt(dollars) * 100n + BigInt(cents.padEnd(2, '0'));
      if (amount <= 0 || amount > 9_223_372_036_854_775_807n) { setAmountError(t("Enter a positive amount within the supported range.")); return; }
      key.current ??= crypto.randomUUID();
      action.mutate({ path: `/customers/${id}/${refund ? 'refunds' : 'top-ups'}`, key: key.current,
        body: { amount: amount.toString(), originalEntryId: data.get('original') || null, note: data.get('note') || null },
      }, { onSuccess });
    })}>
      {refund && <label>{t("Charge")}<select name="original" required defaultValue=""><option value="">{t("Select a charge")}</option>
        {entries.map(entry => <option key={entry.id} value={entry.id}>{t(entry.kind.replaceAll('_', ' '))} · {minor(entry.amount)} · {timestamp(entry.occurredAt)}</option>)}
      </select></label>}
      <label>{t("Amount (USD)")}<input name="amount" inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" maxLength={20} required placeholder="0.00"
        aria-invalid={Boolean(amountError)} aria-describedby={amountError ? 'amount-error' : undefined} /></label>
      {amountError && <p id="amount-error" role="alert" className="feedback error">{amountError}</p>}
      <label>{t("Note")} <span className="field-hint">{t("Optional")}</span><textarea name="note" rows={3} maxLength={300} /></label>
      <Feedback action={action} />
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={action.isPending} onClick={close}>{t("Cancel")}</button>
        <ActionButton busy={action.isPending}>{refund ? t("Issue refund") : t("Top up wallet")}</ActionButton></div>
    </form>
  </Dialog>;
}

export function CustomerPage({ id, manage, owner }: { id: string; manage: boolean; owner: boolean }) {
  const { t } = useLocale();
  const query = useRead<Customer>(`/customers/${id}`);
  const ledger = useRead<Ledger[]>(`/customers/${id}/ledger`);
  const servers = useRead<PageResult<ServerRow>>(`/servers?customerId=${id}&limit=100`);
  const [payment, setPayment] = useState<'top-up' | 'refund' | null>(null);
  const [notice, setNotice] = useState('');
  const charges = ledger.data?.filter(entry => entry.kind.endsWith('_charge')) ?? [];
  return <Result query={query} loading={t("Loading customer…")}>{customer => <>
    <PageHeading title={customer.name} description={customer.email} back={{ href: '/customers', label: t("Customers") }} />
    <div className="page-stack">
      <div className="detail-pair">
        <Panel title={t("Wallet balance")} className="wallet-panel" actions={<IconTile icon={Wallet} tone="blue" />}>
          <div className="panel-body form-stack"><strong className="balance">{minor(customer.balance)}</strong>
            {owner && <div className="button-group"><button className="button primary" onClick={() => setPayment('top-up')}><Plus size={17} />{t("Top up wallet")}</button>
              {charges.length > 0 && <button className="button secondary" onClick={() => setPayment('refund')}>{t("Refund a charge")}</button>}</div>}
            {notice && <p role="status" className="feedback success"><CheckCircle2 size={18} />{t(notice)}</p>}
          </div>
        </Panel>
        <CustomerStatuses customer={customer} manage={manage} />
      </div>
      <div id="ledger"><Panel title={t("Money movements")} className="table-panel">
        <Result query={ledger} loading={t("Loading money movements…")}>{entries => <Grid headers={[t("Type"), t("Amount"), t("Time (UTC)"), t("Note"), t("Evidence")]} empty={t("No wallet entries.")}
          rows={entries.map(entry => {
            const debit = entry.amount.startsWith('-');
            return [<span className="movement" key={entry.id}><IconTile icon={debit ? ArrowUpRight : ArrowDownLeft} tone={debit ? 'neutral' : 'green'} />{t(entry.kind.replaceAll('_', ' '))}</span>,
              <span className={debit ? 'amount' : 'amount credit'} key="amount">{minor(entry.amount)}</span>, timestamp(entry.occurredAt), entry.note || '—', <ReplayLink key="replay" id={entry.id} />];
          })} />}</Result>
      </Panel></div>
      <Panel title={t("Servers")} className="table-panel" actions={<Link className="button secondary" href={`/servers?customerId=${id}`}>{t("Open in inventory")}</Link>}>
        <Result query={servers} loading={t("Loading customer servers…")}>{result => <Grid headers={[t("Server"), t("Status")]} empty={t("This customer has no servers.")}
          rows={result.items.map(server => [<Link className="resource-link" key={server.id} href={`/servers/${server.id}`}><IconTile icon={Server} /><strong>{server.name}</strong></Link>, <Status key="status" value={server.status} />])} />}</Result>
      </Panel>
    </div>
    {payment && <Payment id={id} entries={charges} refund={payment === 'refund'} close={() => setPayment(null)} onSuccess={() => {
      setNotice(payment === 'refund' ? 'Refund issued.' : 'Wallet topped up.');
      setPayment(null);
    }} />}
  </>}</Result>;
}

export function ServerPage({ id, manage }: { id: string; manage: boolean }) {
  const { t } = useLocale();
  const query = useRead<{ server: ServerRow; assignments: Assignment[]; billing: Hour[]; operations: Operation[] }>(`/servers/${id}`, 2500);
  const allocate = useAction();
  const [terminate, setTerminate] = useState(false);
  const [terminationRequested, setTerminationRequested] = useState(false);
  return <Result query={query} loading={t("Loading server…")}>{({ server, assignments, billing, operations }) => <>
    <PageHeading title={server.name} status={<Status value={server.status} />} description={<Link href={`/customers/${server.customerId}`}>{server.customerName}</Link>}
      back={{ href: '/servers', label: t("Servers") }} actions={manage && server.desiredStatus === 'running' &&
        <button className="button danger-outline" onClick={() => setTerminate(true)}>{t("Terminate server")}</button>} />
    <div className="page-stack">
      {terminationRequested && server.status !== 'terminated' && <p role="status" className="feedback success"><CheckCircle2 size={18} />{t("Termination requested.")}</p>}
      <Panel title={t("Lifecycle")} className="lifecycle-panel">
        <dl className="facts panel-body">
          <div><dt>{t("Created (UTC)")}</dt><dd>{timestamp(server.createdAt)}</dd></div>
          <div><dt>{t("Running since (UTC)")}</dt><dd>{timestamp(server.runningAt)}</dd></div>
          <div><dt>{t("Stopped (UTC)")}</dt><dd>{timestamp(server.stoppedAt)}</dd></div>
        </dl>
      </Panel>
      <Panel title={t("IP assignments")} className="table-panel" actions={manage && server.status === 'running' &&
        <ActionButton className="button secondary" busy={allocate.isPending} onClick={() => allocate.mutate({ path: `/servers/${id}/ips` })}><Plus size={17} />{t("Allocate extra IP")}</ActionButton>}>
        <div className="panel-feedback"><Feedback action={allocate} success={t("IP address allocated.")} /></div>
        <Grid headers={[t("Address"), t("Assigned (UTC)"), t("Released (UTC)")]} empty={t("No IP assignments.")} rows={assignments.map(item => [
          <Link className="resource-link mono" key={`${item.ipId}-${item.version}`} href={`/ips?ip=${item.ipId}`}><IconTile icon={Network} />{item.address}</Link>,
          timestamp(item.startsAt), item.endsAt ? timestamp(item.endsAt) : <Status key="status" value="current" />,
        ])} />
      </Panel>
      <Panel title={t("Billing history")} className="table-panel">
        <Grid headers={[t("Resource"), t("Price"), t("Start (UTC)"), t("End (UTC)"), t("Evidence")]} empty={t("No usage charges.")}
          rows={billing.map(item => [item.resourceKind === 'ip' ? t("IP address") : t("Server"), minor(item.price), timestamp(item.hourStart), timestamp(item.hourEnd),
            <ReplayLink key={item.ledgerEntryId} id={item.ledgerEntryId} />])} />
      </Panel>
      <Panel title={t("Infrastructure operations")} className="table-panel">
        <Grid headers={[t("Action"), t("Status"), t("Attempts"), t("Latest error")]} empty={t("No infrastructure operations.")}
          rows={operations.map(item => [t(item.action), <Status key={item.id} value={item.status} />, item.attempts, t(item.lastError ?? '—')])} />
      </Panel>
    </div>
    {terminate && <TerminateServer server={server} close={() => setTerminate(false)} onSuccess={() => {
      setTerminationRequested(true);
      setTerminate(false);
    }} />}
  </>}</Result>;
}

function TerminateServer({ server, close, onSuccess }: { server: ServerRow; close: () => void; onSuccess: () => void }) {
  const { t } = useLocale();
  const action = useAction();
  return <Dialog title={t('Terminate {server}?', { server: server.name })} description={t("The provider will stop this server. Its usage history stays in the billing desk, and its IPs return to the pool once termination is confirmed.")}
    close={close} busy={action.isPending}>
    <div className="dialog-form form-stack">
      <Feedback action={action} />
      <div className="dialog-actions"><button className="button secondary" disabled={action.isPending} onClick={close}>{t("Cancel")}</button>
        <ActionButton className="button danger" busy={action.isPending} onClick={() => action.mutate({ path: `/servers/${server.id}/terminate` }, { onSuccess })}>{t("Terminate server")}</ActionButton></div>
    </div>
  </Dialog>;
}

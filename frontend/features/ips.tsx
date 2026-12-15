'use client';

import { useLocale } from '../lib/locale';
import { ArrowRightLeft, CheckCircle2, Network, Search } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { ApiError } from '../lib/api';
import { ActionButton, Dialog, Feedback, Grid, IconTile, PageHeading, Panel, Result, Status, submitForm, timestamp, useAction, useRead } from './common';
import type { PageResult, ServerRow } from './server-search';

interface Address { id: string; address: string; version: string; serverId?: string; serverName?: string; customerName?: string }
interface Assignment { id: string; serverId: string; serverName: string; customerName: string; version: string; startsAt: string; endsAt?: string }
const filters = ['All', 'Assigned', 'Available'] as const;

export function IpPool({ manage, selected }: { manage: boolean; selected: string | null }) {
  const { t } = useLocale();
  const addresses = useRead<Address[]>('/ips');
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Address | null>(null);
  const [notice, setNotice] = useState<{ address: string; released: boolean } | null>(null);

  return <>
    <PageHeading title={t("IP pool")} description={t("Assign addresses, move them between servers, and inspect assignment history.")} />
    <Result query={addresses} loading={t("Loading IP pool…")}>{items => {
      const assigned = items.filter(ip => ip.serverId).length;
      const counts = { All: items.length, Assigned: assigned, Available: items.length - assigned };
      const selectedIp = items.find(ip => ip.id === selected);
      const needle = search.trim().toLowerCase();
      const visible = items.filter(ip => (filter === 'All' || Boolean(ip.serverId) === (filter === 'Assigned')) &&
        [ip.address, ip.serverName, ip.customerName].some(value => value?.toLowerCase().includes(needle)));

      return <div className="page-stack">
        {selected && <Panel title={selectedIp ? t('History for {address}', { address: selectedIp.address }) : t("Assignment history")} className="table-panel"
          actions={selectedIp && manage && <button className="button secondary" onClick={() => setEditing(selectedIp)}><ArrowRightLeft size={17} />{selectedIp.serverId ? t("Change assignment") : t("Assign IP")}</button>}>
          <IpHistory id={selected} />
        </Panel>}
        {notice && <p role="status" className="feedback success"><CheckCircle2 size={18} />{t(
          notice.released ? '{address} returned to the pool.' : '{address} assignment updated.', { address: notice.address },
        )}</p>}
        <Panel title={t("Address inventory")} className="table-panel ip-table">
          <div className="pool-toolbar">
            <div className="segment" role="group" aria-label={t("Assignment state")}>{filters.map(option => <button type="button" aria-pressed={filter === option}
              key={option} onClick={() => setFilter(option)}>{t(option)} <span>{counts[option]}</span></button>)}</div>
            <label>{t("Search addresses")}<span className="input-icon"><Search size={17} aria-hidden="true" /><input type="search" placeholder={t("IP, server, or customer")}
              value={search} onChange={event => setSearch(event.target.value)} maxLength={120} /></span></label>
          </div>
          <Grid headers={[t("IP address"), t("Status"), t("Server / customer"), ...(manage ? [t("Action")] : [])]} empty={t("No matching IP addresses.")}
            rows={visible.map(ip => [
              <Link key={ip.id} className="resource-link mono" aria-current={selected === ip.id ? 'location' : undefined} href={`/ips?ip=${ip.id}`}><IconTile icon={Network} />{ip.address}</Link>,
              <Status key="status" value={ip.serverId ? 'assigned' : 'available'} />,
              ip.serverId ? <div className="cell-stack" key="server"><Link href={`/servers/${ip.serverId}`}>{ip.serverName}</Link><small>{ip.customerName}</small></div> : <span className="muted unassigned-address" key="unassigned">—</span>,
              ...(manage ? [<button className="button secondary" key="change" aria-label={`${ip.serverId ? t("Change assignment for") : t("Assign IP")} ${ip.address}`}
                onClick={() => { setNotice(null); setEditing(ip); }}>{ip.serverId ? t("Change assignment") : t("Assign IP")}</button>] : []),
            ])} />
        </Panel>
      </div>;
    }}</Result>
    {editing && <TransferIp ip={editing} close={() => setEditing(null)} onRefresh={() => { void addresses.refetch(); setEditing(null); }}
      onSuccess={released => { setNotice({ address: editing.address, released }); setEditing(null); }} />}
  </>;
}

function TransferIp({ ip, close, onSuccess, onRefresh }: { ip: Address; close: () => void; onSuccess: (release: boolean) => void; onRefresh: () => void }) {
  const { t } = useLocale();
  const action = useAction();
  const [search, setSearch] = useState('');
  const [destination, setDestination] = useState('');
  const deferred = useDeferredValue(search.trim());
  const servers = useRead<PageResult<ServerRow>>(`/servers?status=running&limit=20&q=${encodeURIComponent(deferred)}`);
  const release = destination === 'release';
  const conflict = action.error instanceof ApiError && action.error.status === 409;

  return <Dialog title={`${ip.serverId ? t("Change assignment for") : t("Assign")} ${ip.address}`} close={close} busy={action.isPending}
    description={ip.serverName ? t('Currently assigned to {server} ({customer}).', { server: ip.serverName, customer: ip.customerName ?? '' })
      : t("This IP is available in the pool.")}>
    <form className="dialog-form form-stack" onSubmit={event => submitForm(event, () => action.mutate({
      path: `/ips/${ip.id}/assignment`, method: 'PUT', body: { serverId: release ? null : destination, expectedVersion: ip.version },
    }, { onSuccess: () => onSuccess(release) }))}>
      <label>{t("Find a server")}<input type="search" placeholder={t("Server name")} maxLength={120} value={search}
        onChange={event => { setSearch(event.target.value); setDestination(''); }} /></label>
      <label>{t("Destination")}<select value={destination} onChange={event => setDestination(event.target.value)} required>
        <option value="">{servers.isPending ? t("Finding servers…") : t("Select action or server")}</option>
        {ip.serverId && <option value="release">{t("Return to pool")}</option>}
        {servers.data?.items.filter(server => server.id !== ip.serverId).map(server => <option key={server.id} value={server.id}>{server.name} · {server.customerName}</option>)}
      </select></label>
      {servers.error && <p role="alert" className="feedback error">{t(servers.error.message)} <button type="button" className="button secondary" onClick={() => servers.refetch()}>{t("Retry")}</button></p>}
      <p className="field-hint">{release ? t("A running server must keep at least one IP.") : t("The payer for the current purchased hour stays the same.")}</p>
      <Feedback action={action} />
      {conflict && <button type="button" className="button secondary" onClick={onRefresh}>{t("Refresh assignments")}</button>}
      <div className="dialog-actions"><button type="button" className="button secondary" disabled={action.isPending} onClick={close}>{t("Cancel")}</button>
        <ActionButton className={`button ${release ? 'danger' : 'primary'}`} busy={action.isPending}
          disabled={!destination || search.trim() !== deferred}>{release ? t("Release IP") : t("Save assignment")}</ActionButton></div>
    </form>
  </Dialog>;
}

function IpHistory({ id }: { id: string }) {
  const { t } = useLocale();
  const history = useRead<Assignment[]>(`/ips/${id}/history`);
  return <Result query={history} loading={t("Loading assignment history…")}>{rows => <Grid headers={[t("Server"), t("Customer"), t("Assigned (UTC)"), t("Released (UTC)"), t("Version")]}
    empty={t("This IP has no assignment history.")} rows={rows.map(row => [<Link key={row.id} href={`/servers/${row.serverId}`}>{row.serverName}</Link>,
      row.customerName, timestamp(row.startsAt), row.endsAt ? timestamp(row.endsAt) : <Status key="open" value="current" />, row.version])} />}</Result>;
}

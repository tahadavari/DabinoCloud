'use client';

import { useQuery } from '@tanstack/react-query';
import { Search, Server, SlidersHorizontal, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { FormEvent } from 'react';
import { get } from '../lib/api';
import { ErrorState, Grid, IconTile, Loading, Pagination, Status, timestamp } from './common';

export interface ServerRow {
  id: string;
  name: string;
  customerId: string;
  customerName: string;
  status: string;
  desiredStatus: string;
  ipCount: number;
  createdAt: string;
  runningAt?: string;
  stoppedAt?: string;
}

export interface PageResult<T> { items: T[]; total: number; page: number; limit: number }
type Loader = (query: string, signal?: AbortSignal) => Promise<PageResult<ServerRow>>;
const statuses = ['pending', 'provisioning', 'running', 'terminating', 'terminated', 'failed'];
const fields = ['q', 'status', 'customerId', 'page', 'limit', 'sort', 'direction'];

export function canonicalServerSearch(params: Pick<URLSearchParams, 'getAll'>): string {
  const canonical = new URLSearchParams();
  for (const field of fields) {
    const values = params.getAll(field);
    values.forEach(value => canonical.append(field, field === 'q' ? value.trim() : value));
  }
  return canonical.toString();
}

export function useServerResults(query: string, load: Loader) {
  return useQuery({ queryKey: ['servers', query], queryFn: ({ signal }) => load(query, signal) });
}

export function ServerSearch({ customers }: { customers: { id: string; name: string }[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const query = canonicalServerSearch(params);
  const results = useServerResults(query, (search, signal) => get(`/servers?${search}`, signal));
  const selectedCustomer = params.get('customerId');
  const hasFilters = Boolean(params.get('q') || params.get('status') || selectedCustomer || params.get('sort') || params.get('direction'));

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value !== 'string' || !value.trim()) continue;
      if ((key === 'sort' && value === 'createdAt') || (key === 'direction' && value === 'desc')) continue;
      next.set(key, value.trim());
    }
    const limit = params.get('limit');
    if (limit) next.set('limit', limit);
    router.push(next.size ? `/servers?${next}` : '/servers');
  }

  function go(page: number) {
    const next = new URLSearchParams(query);
    next.set('page', String(page));
    router.push(`/servers?${next}`);
  }

  return <>
    <form className="form-grid server-toolbar" key={query} onSubmit={filter}>
      <label className="server-search-field">Search<span className="input-icon"><Search size={17} aria-hidden="true" /><input name="q" placeholder="Server name" defaultValue={params.get('q') ?? ''} maxLength={120} /></span></label>
      <label>Status<select name="status" defaultValue={params.get('status') ?? ''}>
        <option value="">All statuses</option>{statuses.map(status => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}
      </select></label>
      <label>Customer<select name="customerId" defaultValue={selectedCustomer ?? ''}>
        <option value="">All customers</option>
        {selectedCustomer && !customers.some(customer => customer.id === selectedCustomer) && <option value={selectedCustomer}>Selected customer</option>}
        {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
      </select></label>
      <label>Sort by<select name="sort" defaultValue={params.get('sort') ?? 'createdAt'}>
        <option value="createdAt">Created</option><option value="name">Name</option><option value="status">Status</option>
      </select></label>
      <label>Direction<select name="direction" defaultValue={params.get('direction') ?? 'desc'}>
        <option value="desc">Descending</option><option value="asc">Ascending</option>
      </select></label>
      <div className="toolbar-actions"><button className="button secondary"><SlidersHorizontal size={16} />Apply</button>
        {hasFilters && <Link className="button ghost icon-button" href="/servers" aria-label="Clear filters" title="Clear filters"><X size={18} /></Link>}</div>
    </form>
    {results.isPending ? <Loading label="Loading servers…" /> : results.isError ?
      <ErrorState title="Could not load servers" error={results.error} retry={results.refetch} /> :
      <>
        <Grid headers={['Server', 'Customer', 'Status', 'IPs', 'Created (UTC)']} empty={hasFilters ? 'No matching servers.' : 'No servers yet.'}
          hint={hasFilters ? 'Try changing the search or clearing your filters.' : undefined}
          rows={results.data.items.map(server => [
            <Link className="resource-link" key={server.id} href={`/servers/${server.id}`}><IconTile icon={Server} /><strong>{server.name}</strong></Link>,
            <Link key={server.customerId} href={`/customers/${server.customerId}`}>{server.customerName}</Link>,
            <Status key="status" value={server.status} />, server.ipCount, timestamp(server.createdAt),
          ])} />
        {(results.data.total > 0 || results.data.page > 1) && <Pagination {...results.data} onPage={go} />}
      </>}
  </>;
}

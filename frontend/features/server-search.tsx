'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { FormEvent } from 'react';
import { get } from '../lib/api';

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

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) next.set(key, value.trim());
    }
    router.push(`/servers?${next}`);
  }

  function go(page: number) {
    const next = new URLSearchParams(query);
    next.set('page', String(page));
    router.push(`/servers?${next}`);
  }

  return <>
    <form className="filters" key={query} onSubmit={filter}>
      <label>Search <input name="q" placeholder="Server name" defaultValue={params.get('q') ?? ''} maxLength={120} /></label>
      <label>Status <select name="status" defaultValue={params.get('status') ?? ''}>
        <option value="">All statuses</option>{statuses.map(status => <option key={status}>{status}</option>)}
      </select></label>
      <label>Customer <select name="customerId" defaultValue={params.get('customerId') ?? ''}>
        <option value="">All customers</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
      </select></label>
      <label>Sort by <select name="sort" defaultValue={params.get('sort') ?? 'createdAt'}>
        <option value="createdAt">Created</option><option value="name">Name</option><option value="status">Status</option>
      </select></label>
      <label>Direction <select name="direction" defaultValue={params.get('direction') ?? 'desc'}>
        <option value="desc">Descending</option><option value="asc">Ascending</option>
      </select></label>
      <button>Apply</button>
    </form>
    {results.isPending ? <p role="status">Loading servers…</p> : results.isError ?
      <p role="alert">Could not load servers. {results.error.message} <button onClick={() => results.refetch()}>Retry</button></p> :
      <>
        {results.data.items.length === 0 ? <p>No matching servers.</p> : <div className="table-scroll"><table>
          <thead><tr><th scope="col">Server</th><th scope="col">Customer</th><th scope="col">Status</th><th scope="col">IPs</th><th scope="col">Created (UTC)</th></tr></thead>
          <tbody>{results.data.items.map(server => <tr key={server.id}>
            <td><Link href={`/servers/${server.id}`}>{server.name}</Link></td><td><Link href={`/customers/${server.customerId}`}>{server.customerName}</Link></td>
            <td><span data-status={server.status} className="status">{server.status}</span></td><td>{server.ipCount}</td><td>{new Date(server.createdAt).toISOString().slice(0, 16).replace('T', ' ')}</td>
          </tr>)}</tbody>
        </table></div>}
        <div className="pagination"><button onClick={() => go(results.data.page - 1)} disabled={results.data.page <= 1}>Previous</button>
          <span>Page {results.data.page} · {results.data.total} results</span>
          <button onClick={() => go(results.data.page + 1)} disabled={results.data.page * results.data.limit >= results.data.total}>Next</button></div>
      </>}
  </>;
}

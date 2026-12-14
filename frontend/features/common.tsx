'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FormEvent, ReactNode } from 'react';
import { get, mutate } from '../lib/api';

export function useRead<T>(path: string, refresh?: number) {
  return useQuery({ queryKey: [path], queryFn: ({ signal }) => get<T>(path, signal), refetchInterval: refresh });
}

export function useAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = 'POST', body, key }: { path: string; method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown; key?: string }) =>
      mutate<{ id?: string } | undefined>(path, method, body, key),
    onSuccess: () => client.invalidateQueries({ predicate: query => !String(query.queryKey[0]).startsWith('/auth/') }),
  });
}

export function Result<T>({ query, children }: {
  query: { isPending: boolean; error: Error | null; data?: T; refetch: () => unknown };
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <p role="status">Loading…</p>;
  if (query.error) return <p role="alert">{query.error.message} <button onClick={() => query.refetch()}>Retry</button></p>;
  return query.data === undefined ? null : children(query.data);
}

export function Grid({ headers, rows, empty }: { headers: string[]; rows: ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="muted">{empty}</p>;
  return <div className="table-scroll"><table>
    <thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

export function timestamp(value?: string | null) {
  return value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '—';
}

export function minor(value: string) {
  const cents = BigInt(value);
  const absolute = cents < BigInt(0) ? -cents : cents;
  return `${cents < BigInt(0) ? '−' : ''}$${(absolute / BigInt(100)).toLocaleString('en-US')}.${String(absolute % BigInt(100)).padStart(2, '0')}`;
}

export function submitForm(event: FormEvent<HTMLFormElement>, fn: (data: FormData) => void) {
  event.preventDefault();
  fn(new FormData(event.currentTarget));
}

export function Feedback({ action }: { action: ReturnType<typeof useAction> }) {
  if (action.isError) return <p role="alert" className="form-error">{action.error.message}</p>;
  return action.isSuccess ? <p role="status" className="form-success">Saved.</p> : null;
}

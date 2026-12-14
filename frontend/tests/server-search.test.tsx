import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { canonicalServerSearch, type PageResult, type ServerRow, useServerResults } from '../features/server-search';

function result(name: string): PageResult<ServerRow> {
  return { page: 1, limit: 25, total: 1, items: [{ id: name, customerId: '1', customerName: 'Demo',
    name, status: 'running', desiredStatus: 'running', ipCount: 1, createdAt: '2026-12-14T12:00:00Z' }] };
}

describe('server search', () => {
  it('canonicalizes full filters independently of URL parameter order', () => {
    const left = new URLSearchParams('direction=asc&page=2&customerId=demo&status=running&q=test&sort=name');
    const right = new URLSearchParams('q=%20test&sort=name&status=running&customerId=demo&page=2&direction=asc');
    expect(canonicalServerSearch(left)).toBe(canonicalServerSearch(right));
    expect(canonicalServerSearch(left)).toContain('customerId=demo');
  });

  it('keeps results B when older results A complete after B and ignore cancellation', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const a = Promise.withResolvers<PageResult<ServerRow>>();
    const b = Promise.withResolvers<PageResult<ServerRow>>();
    const load = vi.fn((query: string) => query === 'q=A' ? a.promise : b.promise);
    const hook = renderHook(({ query }) => useServerResults(query, load), {
      initialProps: { query: 'q=A' },
      wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
    });
    await waitFor(() => expect(load.mock.calls.some(([query]) => query === 'q=A')).toBe(true));
    hook.rerender({ query: 'q=B' });
    await waitFor(() => expect(load.mock.calls.some(([query]) => query === 'q=B')).toBe(true));
    await act(async () => { b.resolve(result('B')); });
    await waitFor(() => expect(hook.result.current.data?.items[0]?.name).toBe('B'));
    await act(async () => { a.resolve(result('A')); });
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(hook.result.current.data?.items[0]?.name).toBe('B');
    hook.unmount();
    queryClient.clear();
  });
});

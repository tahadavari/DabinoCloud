export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function read<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, { ...options, cache: 'no-store' });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new ApiError(response.status, problem?.detail ?? problem?.title ?? `HTTP ${response.status}`);
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function get<T>(path: string, signal?: AbortSignal) {
  return read<T>(path, { signal });
}

export async function mutate<T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown, key?: string) {
  const { token } = await get<{ token: string }>('/auth/csrf');
  const headers = new Headers({ 'X-CSRF-Token': token });
  if (key) headers.set('Idempotency-Key', key);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  return read<T>(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

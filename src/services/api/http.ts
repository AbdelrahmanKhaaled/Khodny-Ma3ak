/** Minimal typed HTTP client for the future admin API. Not used in demo mode. */
import { ServiceError, type ListParams } from '@/services/contracts';

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/admin/v1';
let tokenProvider: () => string | undefined = () => undefined;
export const setTokenProvider = (fn: () => string | undefined) => (tokenProvider = fn);

export function toQuery(p?: ListParams): string {
  if (!p) return '';
  const q = new URLSearchParams();
  if (p.search) q.set('q', p.search);
  if (p.page) q.set('page', String(p.page));
  if (p.pageSize) q.set('pageSize', String(p.pageSize));
  if (p.sort) q.set('sort', `${p.sort.dir === 'desc' ? '-' : ''}${p.sort.key}`);
  Object.entries(p.filters ?? {}).forEach(([k, v]) => v && v !== 'all' && q.set(`filter[${k}]`, v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = tokenProvider();
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ServiceError('تعذّر الاتصال بالخادم', 'network');
  }
  if (!res.ok) {
    const code = res.status === 404 ? 'not_found' : res.status === 403 || res.status === 401 ? 'forbidden' : res.status === 409 ? 'conflict' : res.status === 422 ? 'validation' : 'network';
    let msg = res.statusText;
    try { msg = ((await res.json()) as { message?: string }).message ?? msg; } catch { /* ignore */ }
    throw new ServiceError(msg, code);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const http = {
  get: <T,>(path: string) => request<T>('GET', path),
  post: <T,>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T,>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T,>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  del: <T,>(path: string) => request<T>('DELETE', path),
};

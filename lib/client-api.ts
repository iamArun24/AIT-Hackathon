'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ListKind, Paged } from './types';
async function unwrap<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success)
    throw new Error(result?.error?.message ?? 'Could not complete this operation. Please retry.');
  return result.data as T;
}
export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  return unwrap<T>(response);
}
/** Multipart upload; the browser sets the boundary header itself. */
export async function upload<T = unknown>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.set('file', file);
  const response = await fetch(`/api/${path}`, { method: 'POST', body: form, cache: 'no-store' });
  return unwrap<T>(response);
}
export type ListParams = Record<string, string | number | undefined>;
/**
 * A server-paginated list. Search text is debounced, out-of-order responses are discarded and the
 * list refetches whenever `refreshKey` changes (e.g. the workspace revision marker).
 */
export function useList<T>(
  kind: ListKind,
  params: ListParams = {},
  refreshKey?: unknown,
  enabled = true
) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Paged<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== '') query.set(key, String(value));
  const filterKey = query.toString();
  // A new filter starts from the first page.
  const [lastFilter, setLastFilter] = useState(filterKey);
  if (lastFilter !== filterKey) {
    setLastFilter(filterKey);
    setPage(1);
  }
  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    const q = new URLSearchParams(filterKey);
    q.set('page', String(page));
    try {
      const data = await api<Paged<T>>(`list/${kind}?${q}`);
      if (mine !== seq.current) return;
      // A refresh can shrink the result below the current page.
      if (!data.rows.length && data.count > 0 && page > 1) {
        setPage(Math.max(1, Math.ceil(data.count / data.size)));
        return;
      }
      setResult(data);
      setError('');
    } catch (e) {
      if (mine === seq.current) setError((e as Error).message);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [kind, filterKey, page]);
  const debounce = Boolean(params.search);
  useEffect(() => {
    if (!enabled) return;
    const timer = setTimeout(() => void load(), debounce ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, refreshKey, enabled, debounce]);
  return {
    rows: result?.rows ?? [],
    count: result?.count ?? 0,
    size: result?.size ?? 20,
    page,
    setPage,
    loading,
    error,
    reload: load,
    loaded: result !== null,
  };
}

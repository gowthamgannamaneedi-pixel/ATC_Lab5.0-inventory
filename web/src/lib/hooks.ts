import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { api, type ApiError, type Params } from './api';
import type { Page } from './types';

export function useOnline() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); };
    },
    () => navigator.onLine,
  );
}

export function useDebounced<T>(value: T, ms = 300) {
  const [v, set] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => set(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Search, filters, sort and page live in the URL, so Back and shared links restore the same view. */
export function useListParams() {
  const [params, setParams] = useSearchParams();
  return {
    get: (key: string) => params.get(key) ?? '',
    page: Math.max(1, Number(params.get('page')) || 1),
    set: (changes: Record<string, string | number | null>) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        if (!('page' in changes)) next.delete('page');
        for (const [k, v] of Object.entries(changes)) v === null || v === '' ? next.delete(k) : next.set(k, String(v));
        return next;
      }, { replace: true }),
  };
}

export function useList<T>(path: string, params: Params, enabled = true) {
  return useQuery({ queryKey: [path, params], queryFn: () => api.get<Page<T>>(path, params), placeholderData: keepPreviousData, enabled });
}

/** Runs a change, reports the outcome, and refreshes everything on screen. */
export function useAction<V = void, R = unknown>(fn: (v: V) => Promise<R>, opts: { success?: string | ((r: R, v: V) => string); onSuccess?: (r: R, v: V) => void } = {}) {
  const qc = useQueryClient();
  return useMutation<R, ApiError, V>({
    mutationFn: fn,
    onSuccess: (r, v) => {
      // Stock affects almost every screen, so refresh them all instead of guessing which ones.
      void qc.invalidateQueries();
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r, v) : opts.success);
      opts.onSuccess?.(r, v);
    },
    onError: (e) => {
      toast.error(e.message);
      if (e.code === 'STALE' || e.status === 409) void qc.invalidateQueries();
    },
  });
}

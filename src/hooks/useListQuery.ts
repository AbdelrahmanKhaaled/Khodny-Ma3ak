import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { ListParams, SortDir } from '@/services/contracts';

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * List state (search, filters, sort, page) synced to the URL so views are shareable and survive refresh.
 * Filter keys map 1:1 to `?key=value` params.
 */
export function useListQuery(filterKeys: string[], opts: { pageSize?: number; defaults?: Record<string, string> } = {}) {
  const [sp, setSp] = useSearchParams();
  const [searchInput, setSearchInput] = useState(sp.get('q') ?? '');
  const search = useDebounced(searchInput, 300);
  const pageSize = Number(sp.get('size') ?? opts.pageSize ?? 10);

  useEffect(() => {
    if ((sp.get('q') ?? '') === search) return;
    const next = new URLSearchParams(sp);
    if (search) next.set('q', search);
    else next.delete('q');
    next.delete('page');
    setSp(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const filters = useMemo(
    () => Object.fromEntries(filterKeys.map((k) => [k, sp.get(k) ?? opts.defaults?.[k] ?? undefined])) as Record<string, string | undefined>,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sp, filterKeys.join('|')],
  );
  const sortParam = sp.get('sort');
  const sort = sortParam ? { key: sortParam.replace(/^-/, ''), dir: (sortParam.startsWith('-') ? 'desc' : 'asc') as SortDir } : undefined;
  const page = Number(sp.get('page') ?? 1);

  const update = (mut: (n: URLSearchParams) => void) => {
    const next = new URLSearchParams(sp);
    mut(next);
    setSp(next, { replace: true });
  };

  const params: ListParams = { search: sp.get('q') ?? '', filters, sort, page, pageSize };
  const activeFilterCount = filterKeys.filter((k) => sp.get(k) && sp.get(k) !== 'all').length + (sp.get('q') ? 1 : 0);

  return {
    params,
    searchInput,
    setSearchInput,
    filters,
    setFilter: (key: string, value: string | undefined) => update((n) => { if (value && value !== 'all') n.set(key, value); else n.delete(key); n.delete('page'); }),
    sort,
    setSort: (key: string) => update((n) => {
      const cur = n.get('sort');
      n.set('sort', cur === `-${key}` ? key : `-${key}`);
      n.delete('page');
    }),
    page,
    setPage: (p: number) => update((n) => (p <= 1 ? n.delete('page') : n.set('page', String(p)))),
    pageSize,
    setPageSize: (s: number) => update((n) => { n.set('size', String(s)); n.delete('page'); }),
    clear: () => {
      setSearchInput('');
      update((n) => { filterKeys.forEach((k) => n.delete(k)); n.delete('q'); n.delete('page'); });
    },
    activeFilterCount,
  };
}
export type ListQuery = ReturnType<typeof useListQuery>;

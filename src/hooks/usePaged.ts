import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ListParams, Paged } from '@/services/contracts';

/** Paged list query bound to list params (keeps previous page visible while the next loads). */
export function usePaged<T>(key: string, params: ListParams, fn: (p: ListParams) => Promise<Paged<T>>, enabled = true) {
  return useQuery({ queryKey: [key, params], queryFn: () => fn(params), placeholderData: keepPreviousData, enabled });
}

/** Same list with every matching row (CSV export). */
export function allRows<T>(params: ListParams, fn: (p: ListParams) => Promise<Paged<T>>): () => Promise<T[]> {
  return () => fn({ ...params, page: 1, pageSize: 100000 }).then((r) => r.items);
}

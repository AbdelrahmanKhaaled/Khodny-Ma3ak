/** Shared transport-agnostic contracts used by both mock services and future HTTP adapters. */
export type SortDir = 'asc' | 'desc';

export interface ListParams {
  search?: string;
  filters?: Record<string, string | undefined>;
  sort?: { key: string; dir: SortDir };
  page?: number;
  pageSize?: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export type DateRangeKey = '7d' | '30d' | '90d' | '12m';

export class ServiceError extends Error {
  constructor(message: string, readonly code: 'network' | 'not_found' | 'forbidden' | 'validation' | 'conflict' = 'network') {
    super(message);
  }
}

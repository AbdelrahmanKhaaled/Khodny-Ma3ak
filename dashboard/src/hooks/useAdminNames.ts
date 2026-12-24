import { useQuery } from '@tanstack/react-query';
import { services } from '@/services';

/** id → name map for administrators (assignees, note authors). */
export function useAdminNames() {
  const q = useQuery({ queryKey: ['admin-names'], queryFn: () => services.admins.list({ pageSize: 100000 }), staleTime: 5 * 60_000 });
  const map = new Map((q.data?.items ?? []).map((a) => [a.id, a.name]));
  return { admins: q.data?.items ?? [], nameOf: (id?: string) => (id ? map.get(id) ?? id : '—') };
}

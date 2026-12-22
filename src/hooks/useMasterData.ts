import { useQuery } from '@tanstack/react-query';
import { services } from '@/services';

export const useMasterData = () => useQuery({ queryKey: ['master-data'], queryFn: () => services.masterData.all(), staleTime: 5 * 60_000 });

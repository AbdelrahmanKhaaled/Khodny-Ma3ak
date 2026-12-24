import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ServiceError } from '@/services/contracts';
import { toast } from '@/store/toastStore';

/**
 * Mock mutation helper: runs a service call, toasts the outcome and invalidates cached queries so every
 * derived view (KPIs, badges, lists) reflects the change immediately.
 */
export function useAction<TArgs, TResult = void>(fn: (args: TArgs) => Promise<TResult>, opts: { success?: string | ((r: TResult, a: TArgs) => string); onSuccess?: (r: TResult, a: TArgs) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r, a) => {
      await qc.invalidateQueries();
      const msg = typeof opts.success === 'function' ? opts.success(r, a) : opts.success;
      if (msg) toast.success(msg);
      opts.onSuccess?.(r, a);
    },
    onError: (e) => toast.error(e instanceof ServiceError ? e.message : 'تعذّر تنفيذ العملية. حاول مرة أخرى.'),
  });
}

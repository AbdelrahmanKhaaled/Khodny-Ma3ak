import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { useToastStore, type Toast } from '@/store/toastStore';

const toneCls: Record<Toast['tone'], string> = {
  success: 'text-success',
  error: 'text-error',
  warning: 'text-warning',
  info: 'text-action',
};
const icons = { success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info };

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToastStore((s) => s.dismiss);
  useEffect(() => {
    const id = setTimeout(() => dismiss(toast.id), toast.tone === 'error' ? 6000 : 4000);
    return () => clearTimeout(id);
  }, [toast, dismiss]);
  const Icon = icons[toast.tone];
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className="pointer-events-auto flex w-[min(92vw,380px)] items-start gap-3 rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink shadow-[0_18px_40px_-18px_rgba(9,31,51,.35)]"
    >
      <Icon className={`mt-0.5 size-5 shrink-0 ${toneCls[toast.tone]}`} aria-hidden />
      <p className="flex-1 leading-6">{toast.message}</p>
      <button type="button" aria-label="إغلاق" onClick={() => dismiss(toast.id)} className="rounded-md p-1 text-ink-2 hover:bg-highlight hover:text-ink">
        <X className="size-4" />
      </button>
    </motion.div>
  );
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 end-4 z-[2000] flex flex-col items-end gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}

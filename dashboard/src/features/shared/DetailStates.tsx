import { Link } from 'react-router';
import { Button } from '@mui/material';
import { FileQuestion } from 'lucide-react';
import { ServiceError } from '@/services/contracts';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/feedback/States';

/** Loading / not-found / error handling shared by all detail pages. */
export function DetailGate({ isLoading, error, onRetry, backTo, backLabel }: { isLoading: boolean; error: unknown; onRetry: () => void; backTo: string; backLabel: string }) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-4">
        <CardSkeleton height={90} />
        <div className="grid gap-4 lg:grid-cols-3"><CardSkeleton height={260} /><div className="lg:col-span-2"><CardSkeleton height={260} /></div></div>
      </div>
    );
  }
  if (error instanceof ServiceError && error.code === 'not_found') {
    return (
      <div className="kh-card">
        <EmptyState icon={FileQuestion} title="السجل غير موجود" hint="ربما تم حذفه أو أن الرابط غير صحيح." action={<Button variant="outlined" component={Link} to={backTo}>{backLabel}</Button>} />
      </div>
    );
  }
  return <div className="kh-card"><ErrorState onRetry={onRetry} /></div>;
}

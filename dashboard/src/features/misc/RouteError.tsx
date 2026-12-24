import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { Button } from '@mui/material';
import { AlertOctagon } from 'lucide-react';
import { Logo } from '@/components/ui/Logo';

/** Router-level error boundary (unexpected runtime errors, failed lazy chunks). */
export function RouteError() {
  const err = useRouteError();
  const detail = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : '';
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas p-6">
      <div className="kh-card flex max-w-md flex-col items-center gap-4 p-8 text-center">
        <Logo className="h-10" />
        <span className="grid size-12 place-items-center rounded-2xl bg-error-bg text-error"><AlertOctagon className="size-6" /></span>
        <h1 className="text-xl font-extrabold text-ink">حدث خطأ غير متوقع</h1>
        <p className="text-sm leading-6 text-ink-2">نعتذر، تعذّر عرض هذه الصفحة. يمكنك إعادة التحميل أو العودة للوحة الرئيسية.</p>
        {detail && <code className="ltr-run max-w-full truncate rounded-md bg-neutral-bg px-2 py-1 text-xs text-ink-2s">{detail}</code>}
        <div className="flex gap-2">
          <Button variant="contained" onClick={() => window.location.reload()}>إعادة التحميل</Button>
          <Button variant="outlined" component={Link} to="/">الرئيسية</Button>
        </div>
      </div>
    </div>
  );
}

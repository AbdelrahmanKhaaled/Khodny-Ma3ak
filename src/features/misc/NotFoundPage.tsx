import { Link } from 'react-router';
import { Button } from '@mui/material';
import { MapPinOff } from 'lucide-react';
import { Page } from '@/components/ui/Layout';

export default function NotFoundPage() {
  return (
    <Page>
      <div className="kh-card mx-auto mt-10 flex max-w-lg flex-col items-center gap-4 px-8 py-14 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-highlight text-action"><MapPinOff className="size-7" /></span>
        <p className="tabular text-5xl font-extrabold text-brand"><bdi dir="ltr">404</bdi></p>
        <h1 className="text-xl font-extrabold text-ink">الصفحة غير موجودة</h1>
        <p className="text-sm text-ink-2">يبدو أن هذا المسار خرج عن الطريق. تحقق من الرابط أو عد إلى النظرة العامة.</p>
        <Button variant="contained" component={Link} to="/">العودة للنظرة العامة</Button>
      </div>
    </Page>
  );
}

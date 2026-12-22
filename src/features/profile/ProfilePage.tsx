import { Link } from 'react-router';
import { Button } from '@mui/material';
import { ShieldAlert, KeyRound, LogOut } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuthStore } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { Avatar, Ltr } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { fmtDateTime } from '@/utils/format';
import { t } from '@/i18n';

export default function ProfilePage() {
  const { admin, session, roles, signOut } = useAuthStore();
  const nav = useNavigate();
  const role = roles.find((r) => r.id === admin?.roleId);
  if (!admin || !session) return null;
  return (
    <Page>
      <PageHeader title={t.nav.profile} crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.profile }]} />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.4fr]">
        <Section>
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <Avatar name={admin.name} size={72} />
            <p className="text-lg font-extrabold text-ink">{admin.name}</p>
            <Ltr className="text-sm text-ink-2">{admin.email}</Ltr>
            <Badge tone="info">{role?.name}</Badge>
            <Button variant="outlined" color="error" startIcon={<LogOut className="size-4" />} onClick={() => { signOut(); nav('/login', { replace: true }); }}>{t.auth.logout}</Button>
          </div>
        </Section>
        <div className="flex flex-col gap-5">
          <Section title="الجلسة الحالية" subtitle="جلسة عرض تجريبية داخل المتصفح">
            <KeyValue
              items={[
                { label: 'معرّف المدير', value: <Ltr>{admin.id}</Ltr> },
                { label: 'الهاتف', value: <Ltr>{admin.phone}</Ltr> },
                { label: 'بدأت في', value: fmtDateTime(session.issuedAt) },
                { label: 'تنتهي في', value: fmtDateTime(session.expiresAt) },
                { label: 'تذكرني', value: session.remember ? t.common.yes : t.common.no },
                { label: 'التحقق بخطوتين', value: admin.twoFactor ? 'مفعّل (محاكاة)' : 'غير مفعّل' },
              ]}
            />
          </Section>
          <Notice tone="warning" icon={<ShieldAlert className="size-5" />} title={t.auth.demoTitle}>
            {t.auth.demoBody} {t.auth.secureNote} يُخزَّن فقط رمز جلسة عشوائي وبيانات العرض، ولا يوجد خادم مصادقة حقيقي.
          </Notice>
          <Notice tone="neutral" icon={<KeyRound className="size-5" />} title="الصلاحيات">
            لديك {role?.permissions.length ?? 0} صلاحية ضمن دور «{role?.name}». يمكن للمدير العام تعديل الأدوار من <Link className="font-bold text-action hover:underline" to="/admins?tab=roles">المدراء والصلاحيات</Link>.
          </Notice>
        </div>
      </div>
    </Page>
  );
}

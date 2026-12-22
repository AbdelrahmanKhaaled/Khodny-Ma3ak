import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Ban, CheckCircle2, Gift, Eye } from 'lucide-react';
import { services } from '@/services';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { StatusBadge } from '@/components/ui/Badge';
import { Avatar, Ltr } from '@/components/ui/Text';
import { PillTabs } from '@/components/data/Filters';
import { DataTable } from '@/components/data/DataTable';
import { Timeline } from '@/components/domain/Blocks';
import { MiniStat } from '@/components/domain/Blocks';
import { EmptyState } from '@/components/feedback/States';
import { DetailGate } from '@/features/shared/DetailStates';
import { packageColumns, ratingColumns, reportColumns, requestColumns, rideColumns, shipmentColumns } from '@/features/shared/columns';
import { fmtDate, fmtRelative, maskPhone } from '@/utils/format';
import { t } from '@/i18n';

type Tab = 'requests' | 'shipments' | 'rides' | 'packages' | 'ratings' | 'reports' | 'activity';

export default function CustomerDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const [tab, setTab] = useState<Tab>('requests');
  const [confirm, setConfirm] = useState(false);
  const [reveal, setReveal] = useState(false);
  const q = useQuery({ queryKey: ['customer', id], queryFn: () => services.customers.get(id) });
  const setStatus = useAction((a: { status: 'active' | 'suspended'; reason?: string }) => services.customers.setStatus(id, a.status, a.reason), {
    success: (_, a) => (a.status === 'suspended' ? 'تم إيقاف الحساب' : 'تمت إعادة تفعيل الحساب'),
    onSuccess: () => setConfirm(false),
  });
  const crumbs = [{ label: t.nav.overview, to: '/' }, { label: t.nav.customers, to: '/customers' }, { label: id }];

  if (!q.data) return <Page><PageHeader title={<Ltr>{id}</Ltr>} crumbs={crumbs} /><DetailGate isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()} backTo="/customers" backLabel="العودة للعملاء" /></Page>;
  const d = q.data;
  const c = d.customer;
  const suspended = c.status === 'suspended';
  const activePkg = d.packages.find((p) => p.status === 'active' || p.status === 'near_expiry');

  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'requests', label: 'الطلبات', count: d.requests.length },
    { value: 'shipments', label: 'الشحنات', count: d.shipments.length },
    { value: 'rides', label: 'التوصيلات', count: d.rides.length },
    { value: 'packages', label: 'الباقات', count: d.packages.length },
    { value: 'ratings', label: 'التقييمات', count: d.ratings.length },
    { value: 'reports', label: 'البلاغات', count: d.reports.length },
    { value: 'activity', label: 'سجل التدقيق', count: d.activity.length },
  ];

  return (
    <Page>
      <PageHeader
        crumbs={crumbs}
        title={<span className="flex items-center gap-3"><Avatar name={c.name} size={44} />{c.name}</span>}
        badges={<StatusBadge kind="accountStatus" value={c.status} />}
        description={<>عميل منذ {fmtDate(c.joinedAt)} · آخر نشاط {fmtRelative(c.lastActiveAt)} · <Ltr>{c.id}</Ltr></>}
        actions={
          <>
            {can('packages.manage') && !suspended && !activePkg && (
              <Button variant="outlined" startIcon={<Gift className="size-4" />} onClick={() => nav(`/packages?action=activate&customer=${c.id}`)}>تفعيل باقة</Button>
            )}
            {can('customers.manage') && (
              suspended
                ? <Button variant="contained" color="success" startIcon={<CheckCircle2 className="size-4" />} onClick={() => setConfirm(true)}>إعادة التفعيل</Button>
                : <Button variant="outlined" color="error" startIcon={<Ban className="size-4" />} onClick={() => setConfirm(true)}>إيقاف الحساب</Button>
            )}
          </>
        }
      />
      {suspended && <div className="mb-5"><Notice tone="error" icon={<Ban className="size-5" />} title="الحساب موقوف">{c.suspendedReason ?? 'بدون سبب مسجّل'}</Notice></div>}

      <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
        <div className="flex flex-col gap-5">
          <Section title="بيانات الحساب">
            <KeyValue cols={1} items={[
              {
                label: 'الهاتف',
                value: (
                  <span className="flex items-center gap-2">
                    <Ltr>{reveal ? c.phone : maskPhone(c.phone)}</Ltr>
                    {!reveal && can('customers.manage') && <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-action hover:underline" onClick={() => setReveal(true)}><Eye className="size-3.5" />إظهار</button>}
                  </span>
                ),
              },
              { label: 'البريد الإلكتروني', value: c.email ? <Ltr>{c.email}</Ltr> : '—' },
              { label: 'المدينة', value: c.cityName },
              { label: 'العناوين المحفوظة', value: `${c.addressesCount} عنوان` },
            ]} />
          </Section>
          <div className="grid grid-cols-2 gap-3">
            <MiniStat label="إجمالي الحجوزات" value={c.bookingsCount} />
            <MiniStat label="نشطة حاليًا" value={c.activeBookings} />
            <MiniStat label="تقييمات قدّمها" value={c.ratingsGiven} />
            <MiniStat label="بلاغات مفتوحة" value={c.openReports} tone={c.openReports ? 'warning' : undefined} />
          </div>
          <Section title="الباقة الحالية">
            {activePkg ? (
              <div className="flex flex-col gap-2 text-sm">
                <div className="flex items-center justify-between"><b>{activePkg.templateName}</b><StatusBadge kind="packageStatus" value={activePkg.status} /></div>
                <p className="text-ink-2s">مستخدم {activePkg.used}{activePkg.usageLimit !== null ? ` من ${activePkg.usageLimit}` : ' (غير محدود)'} · تنتهي {fmtDate(activePkg.expiresAt)}</p>
                <p className="text-xs text-ink-2">الباقات امتيازات تُفعَّل إداريًا ولا تغطي تكلفة النقل.</p>
                <Link to={`/packages?customer=${c.id}`} className="text-xs font-bold text-action hover:underline">إدارة الباقة</Link>
              </div>
            ) : <p className="text-sm text-ink-2">لا توجد باقة فعّالة.</p>}
          </Section>
        </div>
        <div className="kh-card min-w-0 overflow-hidden">
          <div className="border-b border-line p-3"><PillTabs value={tab} onChange={setTab} items={tabs} ariaLabel="سجلات العميل" /></div>
          {tab === 'requests' && <DataTable caption="طلبات العميل" columns={requestColumns} rows={d.requests} rowKey={(r) => r.id} onRowClick={(r) => nav(`/negotiations/${r.id}`)} empty={<EmptyState compact title="لا توجد طلبات" hint="" />} />}
          {tab === 'shipments' && <DataTable caption="شحنات العميل" columns={shipmentColumns().filter((x) => x.key !== 'customer')} rows={d.shipments} rowKey={(r) => r.id} onRowClick={(r) => nav(`/shipments/${r.id}`)} empty={<EmptyState compact title="لا توجد شحنات" hint="" />} />}
          {tab === 'rides' && <DataTable caption="توصيلات العميل" columns={rideColumns.filter((x) => x.key !== 'customer')} rows={d.rides} rowKey={(r) => r.id} onRowClick={(r) => nav(`/rides/${r.id}`)} empty={<EmptyState compact title="لا توجد توصيلات" hint="" />} />}
          {tab === 'packages' && <DataTable caption="باقات العميل" columns={packageColumns.filter((x) => x.key !== 'customer')} rows={d.packages} rowKey={(r) => r.id} empty={<EmptyState compact title="لم تُفعّل باقات لهذا العميل" hint="" />} />}
          {tab === 'ratings' && <DataTable caption="تقييمات العميل" columns={ratingColumns} rows={d.ratings} rowKey={(r) => r.id} empty={<EmptyState compact title="لا توجد تقييمات" hint="" />} />}
          {tab === 'reports' && <DataTable caption="بلاغات مرتبطة" columns={reportColumns} rows={d.reports} rowKey={(r) => r.id} onRowClick={(r) => nav(`/reports/${r.id}`)} empty={<EmptyState compact title="لا توجد بلاغات" hint="" />} />}
          {tab === 'activity' && (
            <div className="p-5">
              <Timeline events={d.activity.map((a) => ({ id: a.id, at: a.at, label: a.summary, actor: a.actorName }))} emptyText="لا توجد إجراءات إدارية مسجّلة على هذا الحساب." />
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        tone={suspended ? 'primary' : 'error'}
        title={suspended ? `إعادة تفعيل حساب ${c.name}` : `إيقاف حساب ${c.name}`}
        body={suspended ? 'سيتمكن العميل من إرسال طلبات جديدة. الحجوزات السابقة لا تتأثر.' : 'لن يتمكن العميل من إرسال طلبات جديدة. الحجوزات المؤكدة الحالية لا تُلغى تلقائيًا (سياسة الإلغاء قرار معلّق DEC-08).'}
        confirmLabel={suspended ? 'إعادة التفعيل' : 'إيقاف الحساب'}
        requireReason={!suspended}
        loading={setStatus.isPending} error={setStatus.error}
        onClose={() => setConfirm(false)}
        onConfirm={(reason) => setStatus.mutate({ status: suspended ? 'active' : 'suspended', reason })}
      />
    </Page>
  );
}

import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { Ban, CheckCircle2, ShieldCheck, Car, TrainFront, Plane, BadgeCheck } from 'lucide-react';
import { services } from '@/services';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { Avatar, Ltr } from '@/components/ui/Text';
import { PillTabs } from '@/components/data/Filters';
import { DataTable } from '@/components/data/DataTable';
import { MiniStat, Timeline } from '@/components/domain/Blocks';
import { EmptyState } from '@/components/feedback/States';
import { DetailGate } from '@/features/shared/DetailStates';
import { ratingColumns, reportColumns, requestColumns, rideColumns, shipmentColumns, tripColumns } from '@/features/shared/columns';
import { EligibilityMark } from './CaptainsPage';
import { fmtDate, fmtDecimal, fmtRelative, maskPhone } from '@/utils/format';
import { t } from '@/i18n';

type Tab = 'trips' | 'requests' | 'shipments' | 'rides' | 'ratings' | 'reports' | 'verification';

export default function CaptainDetailPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const can = useCan();
  const [tab, setTab] = useState<Tab>('trips');
  const [confirm, setConfirm] = useState(false);
  const q = useQuery({ queryKey: ['captain', id], queryFn: () => services.captains.get(id) });
  const setStatus = useAction((a: { status: 'active' | 'suspended'; reason?: string }) => services.captains.setStatus(id, a.status, a.reason), {
    success: (_, a) => (a.status === 'suspended' ? 'تم إيقاف حساب الكابتن' : 'تمت إعادة تفعيل الحساب'),
    onSuccess: () => setConfirm(false),
  });
  const crumbs = [{ label: t.nav.overview, to: '/' }, { label: t.nav.captains, to: '/captains' }, { label: id }];
  if (!q.data) return <Page><PageHeader title={<Ltr>{id}</Ltr>} crumbs={crumbs} /><DetailGate isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()} backTo="/captains" backLabel="العودة للكباتن" /></Page>;

  const { captain: c, subscription: sub } = q.data;
  const d = q.data;
  const suspended = c.status === 'suspended';
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'trips', label: 'الرحلات', count: d.trips.length },
    { value: 'requests', label: 'الطلبات', count: d.requests.length },
    { value: 'shipments', label: 'الشحنات', count: d.shipments.length },
    { value: 'rides', label: 'التوصيلات', count: d.rides.length },
    { value: 'ratings', label: 'التقييمات', count: d.ratings.length },
    { value: 'reports', label: 'البلاغات', count: d.reports.length },
    { value: 'verification', label: 'سجل التحقق', count: c.verification.history.length },
  ];
  const TIcon = { private_vehicle: Car, public_transport: TrainFront, flight: Plane };

  return (
    <Page>
      <PageHeader
        crumbs={crumbs}
        title={<span className="flex items-center gap-3"><Avatar name={c.name} size={44} />{c.name}</span>}
        badges={<><StatusBadge kind="verificationStatus" value={c.verification.status} /><StatusBadge kind="accountStatus" value={c.status} /></>}
        description={<>كابتن منذ {fmtDate(c.joinedAt)} · آخر نشاط {fmtRelative(c.lastActiveAt)} · <Ltr>{c.id}</Ltr></>}
        actions={
          <>
            {can('verification.view') && c.verification.status !== 'verified' && <Button variant="outlined" startIcon={<ShieldCheck className="size-4" />} component={Link} to={`/verification?captain=${c.id}`}>مراجعة التحقق</Button>}
            {can('subscriptions.view') && <Button variant="outlined" startIcon={<BadgeCheck className="size-4" />} component={Link} to={`/subscriptions?captain=${c.id}`}>الاشتراك</Button>}
            {can('captains.manage') && (suspended
              ? <Button variant="contained" color="success" startIcon={<CheckCircle2 className="size-4" />} onClick={() => setConfirm(true)}>إعادة التفعيل</Button>
              : <Button variant="outlined" color="error" startIcon={<Ban className="size-4" />} onClick={() => setConfirm(true)}>إيقاف الحساب</Button>)}
          </>
        }
      />
      {suspended && <div className="mb-5"><Notice tone="error" icon={<Ban className="size-5" />} title="الحساب موقوف">{c.suspendedReason ?? 'بدون سبب مسجّل'}</Notice></div>}

      <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
        <div className="flex flex-col gap-5">
          <Section title="أهلية نشر الرحلات" subtitle="هوية موثّقة + اشتراك فعّال + حساب نشط">
            <div className="flex flex-col gap-3">
              <EligibilityMark c={c} />
              {!c.eligible && <ul className="list-disc ps-5 text-xs leading-6 text-ink-2s">{c.eligibilityReasons.map((r) => <li key={r}>{r}</li>)}</ul>}
              <div className="flex items-center justify-between rounded-xl bg-neutral-bg px-3 py-2.5 text-sm">
                <span>الاشتراك: <b>{sub.planName || '—'}</b></span>
                <StatusBadge kind="subscriptionStatus" value={sub.status} />
              </div>
              {sub.endAt && <p className="text-xs text-ink-2">ينتهي {fmtDate(sub.endAt)}{sub.daysLeft !== null && sub.daysLeft >= 0 ? ` · متبقي ${sub.daysLeft} يوم` : ''}</p>}
            </div>
          </Section>
          <Section title="الخدمات ووسائل السفر">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-1.5">{c.services.map((s) => <ServiceBadge key={s} service={s} />)}</div>
              <ul className="flex flex-col gap-2">
                {c.transportMethods.map((m) => {
                  const I = TIcon[m];
                  return <li key={m} className="flex items-center gap-2 text-sm"><I className="size-4 text-ink-2" />{t.transport[m]}{m === 'public_transport' && c.publicTransportKinds && <span className="text-xs text-ink-2">({c.publicTransportKinds.map((k) => t.publicTransportKind[k]).join('، ')})</span>}</li>;
                })}
              </ul>
              {c.vehicle ? (
                <div className="rounded-xl border border-line p-3">
                  <p className="mb-2 text-xs font-bold text-ink-2s">المركبة المسجّلة (مطلوبة للتوصيلات)</p>
                  <KeyValue items={[
                    { label: 'الموديل', value: `${c.vehicle.model} ${c.vehicle.year}` },
                    { label: 'اللون', value: c.vehicle.color },
                    { label: 'اللوحة', value: c.vehicle.plate },
                    { label: 'المقاعد', value: `${c.vehicle.seats} مقاعد` },
                  ]} />
                </div>
              ) : <p className="text-xs text-ink-2">لا توجد مركبة مسجّلة — لا يمكنه تقديم التوصيلات.</p>}
            </div>
          </Section>
          <Section title="بيانات التواصل">
            <KeyValue cols={1} items={[
              { label: 'الهاتف', value: <Ltr>{can('captains.manage') ? c.phone : maskPhone(c.phone)}</Ltr> },
              { label: 'البريد الإلكتروني', value: c.email ? <Ltr>{c.email}</Ltr> : '—' },
              { label: 'المدينة', value: c.cityName },
            ]} />
          </Section>
          <div className="grid grid-cols-2 gap-3">
            <MiniStat label="الرحلات" value={c.tripsCount} />
            <MiniStat label="رحلات نشطة" value={c.activeTrips} />
            <MiniStat label="متوسط التقييم" value={c.ratingAvg === null ? '—' : fmtDecimal(c.ratingAvg)} />
            <MiniStat label="عدد التقييمات" value={c.ratingsCount} />
          </div>
        </div>
        <div className="kh-card min-w-0 overflow-hidden">
          <div className="border-b border-line p-3"><PillTabs value={tab} onChange={setTab} items={tabs} ariaLabel="سجلات الكابتن" /></div>
          {tab === 'trips' && <DataTable caption="رحلات الكابتن" columns={tripColumns.filter((x) => x.key !== 'captain')} rows={d.trips} rowKey={(r) => r.id} onRowClick={(r) => nav(`/trips/${r.id}`)} empty={<EmptyState compact title="لم ينشر رحلات بعد" hint="" />} />}
          {tab === 'requests' && <DataTable caption="طلبات الكابتن" columns={requestColumns} rows={d.requests} rowKey={(r) => r.id} onRowClick={(r) => nav(`/negotiations/${r.id}`)} empty={<EmptyState compact title="لا توجد طلبات" hint="" />} />}
          {tab === 'shipments' && <DataTable caption="شحنات الكابتن" columns={shipmentColumns().filter((x) => x.key !== 'captain')} rows={d.shipments} rowKey={(r) => r.id} onRowClick={(r) => nav(`/shipments/${r.id}`)} empty={<EmptyState compact title="لا توجد شحنات" hint="" />} />}
          {tab === 'rides' && <DataTable caption="توصيلات الكابتن" columns={rideColumns} rows={d.rides} rowKey={(r) => r.id} onRowClick={(r) => nav(`/rides/${r.id}`)} empty={<EmptyState compact title="لا توجد توصيلات" hint="" />} />}
          {tab === 'ratings' && <DataTable caption="تقييمات الكابتن" columns={ratingColumns} rows={d.ratings} rowKey={(r) => r.id} empty={<EmptyState compact title="لا توجد تقييمات" hint="" />} />}
          {tab === 'reports' && <DataTable caption="بلاغات مرتبطة" columns={reportColumns} rows={d.reports} rowKey={(r) => r.id} onRowClick={(r) => nav(`/reports/${r.id}`)} empty={<EmptyState compact title="لا توجد بلاغات" hint="" />} />}
          {tab === 'verification' && (
            <div className="p-5">
              <Timeline events={[...c.verification.history].reverse().map((h) => ({ id: h.id, at: h.at, label: t.verificationStatus[h.status], actor: h.actor, note: h.note, tone: h.status === 'verified' ? 'success' : h.status === 'needs_completion' ? 'warning' : 'info' }))} />
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        tone={suspended ? 'primary' : 'error'}
        title={suspended ? `إعادة تفعيل حساب ${c.name}` : `إيقاف حساب ${c.name}`}
        body={suspended ? 'سيعود الكابتن لاستقبال الطلبات إذا كان موثّقًا وباشتراك فعّال.' : 'لن يتمكن الكابتن من نشر رحلات أو استقبال طلبات جديدة. الحجوزات المؤكدة لا تُلغى تلقائيًا (DEC-08 / DEC-09 معلّقان).'}
        confirmLabel={suspended ? 'إعادة التفعيل' : 'إيقاف الحساب'}
        requireReason={!suspended}
        loading={setStatus.isPending} error={setStatus.error}
        onClose={() => setConfirm(false)}
        onConfirm={(reason) => setStatus.mutate({ status: suspended ? 'active' : 'suspended', reason })}
      />
    </Page>
  );
}

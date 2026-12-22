import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import {
  Users, IdCard, ShieldCheck, Hourglass, Package, CalendarClock, Route, Car, Gift, BadgeCheck, Flag, Handshake, Send, MapPinned,
  ArrowLeft, PlaneTakeoff, PackageCheck, Inbox, Radio, KeyRound,
} from 'lucide-react';
import { services } from '@/services';
import type { DateRangeKey, OverviewData } from '@/services/contracts';
import { SERVICES } from '@/types/domain';
import { useAuthStore, useCan } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { serviceColors } from '@/theme/tokens';
import { Page, PageHeader, Section } from '@/components/ui/Layout';
import { StatCard } from '@/components/charts/StatCard';
import { BarsChart, DonutChart, TrendChart } from '@/components/charts/Charts';
import { ExportButton, RangeToggle, RANGE_LABELS } from '@/components/data/Filters';
import { CardSkeleton, ErrorState, EmptyState } from '@/components/feedback/States';
import { Badge, ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { IdText, Money, PersonCell } from '@/components/ui/Text';
import { SchematicMap } from '@/components/domain/SchematicMap';
import { fmtDate, fmtMoney, fmtNumber, fmtRelative } from '@/utils/format';
import bannerLocal from '@/assets/images/banner-local-shipping.webp';
import type { Permission } from '@/types/domain';
import { t } from '@/i18n';

const KPI_DEFS: { key: keyof OverviewData['kpis']; label: string; icon: typeof Users; to: string; perm: Permission; tone?: 'action' | 'warning' | 'error' | 'success'; inverse?: boolean; hint?: string }[] = [
  { key: 'customers', label: 'العملاء', icon: Users, to: '/customers', perm: 'customers.view' },
  { key: 'captains', label: 'الكباتن', icon: IdCard, to: '/captains', perm: 'captains.view' },
  { key: 'verifiedCaptains', label: 'كباتن موثّقون', icon: ShieldCheck, to: '/captains?verification=verified', perm: 'captains.view', tone: 'success' },
  { key: 'pendingVerification', label: 'بانتظار التحقق', icon: Hourglass, to: '/verification', perm: 'verification.view', tone: 'warning', inverse: true },
  { key: 'activeShipments', label: 'شحنات نشطة', icon: Package, to: '/shipments/local?status=active', perm: 'shipments.view' },
  { key: 'upcomingTrips', label: 'رحلات قادمة', icon: CalendarClock, to: '/trips?status=upcoming', perm: 'trips.view' },
  { key: 'ongoingTrips', label: 'رحلات جارية', icon: Route, to: '/trips?status=ongoing', perm: 'trips.view' },
  { key: 'activeRides', label: 'حجوزات توصيل نشطة', icon: Car, to: '/rides?status=active', perm: 'rides.view' },
  { key: 'activePackages', label: 'باقات عملاء فعّالة', icon: Gift, to: '/packages?status=active', perm: 'packages.view' },
  { key: 'activeSubscriptions', label: 'اشتراكات كباتن فعّالة', icon: BadgeCheck, to: '/subscriptions', perm: 'subscriptions.view', tone: 'success' },
  { key: 'openNegotiations', label: 'طلبات مفتوحة', icon: Handshake, to: '/negotiations?stage=open', perm: 'negotiations.view' },
  { key: 'openReports', label: 'بلاغات مفتوحة', icon: Flag, to: '/reports?status=active', perm: 'reports.view', tone: 'error', inverse: true },
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'صباح الخير' : 'مساء الخير';
}

function HeroPanel({ data }: { data: OverviewData }) {
  const h = data.todayHighlights;
  const items = [
    { label: 'رحلات تنطلق اليوم', value: h.departuresToday, icon: PlaneTakeoff },
    { label: 'تسليمات اليوم', value: h.deliveriesToday, icon: PackageCheck },
    { label: 'طلبات جديدة اليوم', value: h.newRequestsToday, icon: Inbox },
    { label: 'شحنات بتتبع مفعّل', value: h.trackingActive, icon: Radio },
  ];
  return (
    <div className="relative mb-6 overflow-hidden rounded-[20px] bg-brand-deep text-white dark:bg-[#0B2238]">
      <img src={bannerLocal} alt="" aria-hidden className="pointer-events-none absolute inset-y-0 end-0 h-full w-[42%] object-cover object-left opacity-25 max-lg:hidden [mask-image:linear-gradient(to_left,black_35%,transparent)] rtl:[mask-image:linear-gradient(to_right,black_35%,transparent)]" />
      <div className="relative grid gap-6 p-6 md:grid-cols-[1.1fr_1fr] md:p-7">
        <div>
          <p className="text-xs font-bold text-sky">ملخص اليوم · {fmtDate(new Date().toISOString())}</p>
          <h2 className="mt-2 text-xl font-extrabold leading-snug md:text-[22px]">ثلاث خدمات أساسية، والرحلات هي العمود الفقري للتشغيل.</h2>
          <p className="mt-2 max-w-lg text-sm leading-6 text-white/70">الشحن المحلي والشحن الدولي والتوصيلات تُنفَّذ عبر رحلات ينشرها كباتن موثّقون باشتراك فعّال. لا دفع داخل التطبيق ولا عمولات على النقل.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {SERVICES.map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-bold">
                <span className="size-2 rounded-full" style={{ background: serviceColors.dark[s] }} aria-hidden />
                {t.services[s]}
              </span>
            ))}
          </div>
        </div>
        <ul className="grid grid-cols-2 gap-3 self-center">
          {items.map((i) => (
            <li key={i.label} className="rounded-2xl bg-white/[.07] p-4 ring-1 ring-white/10">
              <i.icon className="size-5 text-sky" aria-hidden />
              <p className="tabular mt-3 text-2xl font-extrabold">{fmtNumber(i.value)}</p>
              <p className="mt-0.5 text-xs text-white/70">{i.label}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function OverviewPage() {
  const [range, setRange] = useState<DateRangeKey>('30d');
  const admin = useAuthStore((s) => s.admin);
  const mode = useUiStore((s) => s.mode);
  const can = useCan();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['overview', range], queryFn: () => services.dashboard.overview(range), placeholderData: (p) => p });
  const d = q.data;
  const svcSeries = SERVICES.map((s) => ({ key: s, label: t.services[s], color: serviceColors[mode][s] }));
  const kpis = KPI_DEFS.filter((k) => can(k.perm));

  const quick = [
    { label: 'تفعيل باقة لعميل', icon: Gift, to: '/packages?action=activate', perm: 'packages.manage' as Permission },
    { label: 'مراجعة طلبات التحقق', icon: ShieldCheck, to: '/verification', perm: 'verification.review' as Permission },
    { label: 'تسجيل بلاغ', icon: Flag, to: '/reports?action=new', perm: 'reports.manage' as Permission },
    { label: 'إرسال إشعار', icon: Send, to: '/notifications?action=new', perm: 'notifications.send' as Permission },
    { label: 'مركز التتبع', icon: MapPinned, to: '/tracking', perm: 'tracking.view' as Permission },
    { label: 'مشكلات كود التسليم', icon: KeyRound, to: '/delivery-issues', perm: 'delivery.view' as Permission },
  ].filter((a) => can(a.perm));

  return (
    <Page>
      <PageHeader
        title={`${greeting()}، ${admin?.name.split(' ')[0] ?? ''}`}
        description="نظرة تشغيلية شاملة على الخدمات الثلاث والرحلات والتحقق والاشتراكات والبلاغات."
        actions={
          <>
            <RangeToggle value={range} onChange={setRange} />
            {d && (
              <ExportButton
                filename={`overview-kpis-${range}`}
                fetchAll={async () => kpis.map((k) => ({ label: k.label, ...d.kpis[k.key] }))}
                columns={[
                  { header: 'المؤشر', value: (r) => r.label },
                  { header: 'القيمة', value: (r) => r.value },
                  { header: `التغير مقابل الفترة السابقة (${RANGE_LABELS[range]}) %`, value: (r) => (r.delta === null ? '' : Math.round(r.delta)) },
                ]}
              />
            )}
          </>
        }
      />

      {q.isError && !d ? (
        <div className="kh-card"><ErrorState onRetry={() => q.refetch()} /></div>
      ) : !d ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <CardSkeleton key={i} height={136} />)}</div>
      ) : (
        <>
          <HeroPanel data={d} />

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {kpis.map((k, i) => (
              <StatCard key={k.key} index={i} label={k.label} value={d.kpis[k.key].value} delta={d.kpis[k.key].delta} spark={d.kpis[k.key].spark} icon={<k.icon className="size-5" />} to={k.to} tone={k.tone} inverse={k.inverse} />
            ))}
          </div>

          <div className="mt-6 grid gap-5 xl:grid-cols-3">
            <Section className="xl:col-span-2" title="الحجوزات المؤكدة حسب الخدمة" subtitle={`عدد الطلبات التي وصلت لتأكيد الحجز · ${RANGE_LABELS[range]}`}>
              <TrendChart data={d.bookingsSeries} series={svcSeries} stacked ariaLabel="الحجوزات المؤكدة حسب الخدمة عبر الزمن" />
            </Section>
            <Section title="توزيع الخدمات" subtitle="حصة كل خدمة من الحجوزات المؤكدة">
              <DonutChart data={d.serviceSplit.map((s) => ({ label: t.services[s.service], value: s.value, color: serviceColors[mode][s.service] }))} centerLabel="حجز مؤكد" ariaLabel="توزيع الحجوزات المؤكدة على الخدمات الثلاث" />
            </Section>
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            <Section title="نمو قاعدة المستخدمين" subtitle="إجمالي تراكمي في نهاية كل فترة">
              <TrendChart
                data={d.growthSeries}
                height={220}
                series={[{ key: 'customers', label: 'العملاء' }, { key: 'captains', label: 'الكباتن' }, { key: 'verified', label: 'كباتن موثّقون' }]}
                ariaLabel="نمو العملاء والكباتن عبر الزمن"
              />
            </Section>
            <Section
              title="اشتراكات الكباتن"
              subtitle="تفعيلات وتجديدات (مصدر الإيراد الوحيد)"
              actions={<Badge tone="info" title="مجموع مبالغ توضيحية — التسعير قرار معلّق DEC-02">{fmtMoney(d.subscriptionSeries.reduce((a, s) => a + Number(s.revenue), 0))}</Badge>}
            >
              <BarsChart data={d.subscriptionSeries} height={220} stacked series={[{ key: 'activations', label: 'تفعيلات' }, { key: 'renewals', label: 'تجديدات' }]} ariaLabel="تفعيلات وتجديدات الاشتراكات" />
            </Section>
            <Section title="معدلات الإكمال" subtitle="آخر 90 يومًا · مكتمل مقابل متعذّر/ملغي">
              <ul className="flex flex-col gap-5">
                {d.completion.map((c) => (
                  <li key={c.service}>
                    <div className="mb-2 flex items-center justify-between">
                      <ServiceBadge service={c.service} />
                      <span className="tabular text-lg font-extrabold text-ink">{c.rate}%</span>
                    </div>
                    <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-neutral-bg" aria-hidden>
                      <div className="h-full rounded-s-full" style={{ width: `${c.rate}%`, background: serviceColors[mode][c.service] }} />
                    </div>
                    <p className="mt-1.5 text-xs text-ink-2">
                      <span className="tabular font-bold text-ink">{fmtNumber(c.completed)}</span> مكتمل · <span className="tabular font-bold text-ink">{fmtNumber(c.failed)}</span> متعذّر أو ملغي
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            {can('tracking.view') && (
              <Section
                className="xl:col-span-2"
                title="لقطة التتبع — شحنات قيد التنفيذ"
                subtitle="مواقع مُبلّغ عنها من جهاز الكابتن أثناء تنفيذ الشحنة فقط. لا تتبع مستمر للكباتن أو للركاب."
                actions={<Button size="small" variant="text" endIcon={<ArrowLeft className="size-4" />} component={Link} to="/tracking">مركز التتبع</Button>}
              >
                <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
                  <SchematicMap shipments={d.trackingSample} height={320} compact cities={[]} onSelect={(id) => nav(`/shipments/${id}`)} />
                  <ul className="flex max-h-[320px] flex-col divide-y divide-line overflow-y-auto">
                    {d.trackingSample.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <IdText id={s.id} to={`/shipments/${s.id}`} />
                          <p className="truncate text-xs text-ink-2">{s.route}</p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <StatusBadge kind="trackingState" value={s.tracking.state} />
                          <span className="text-[11px] text-ink-2">{s.tracking.lastReportedAt ? fmtRelative(s.tracking.lastReportedAt) : '—'}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </Section>
            )}
            {can('verification.view') && (
              <Section title="قائمة انتظار التحقق" subtitle="الأقدم أولًا" actions={<Button size="small" variant="text" component={Link} to="/verification">{t.common.viewAll}</Button>} bodyClassName="p-0">
                {d.verificationQueue.length === 0 ? <EmptyState compact icon={ShieldCheck} title="لا توجد طلبات معلّقة" hint="" /> : (
                  <ul className="divide-y divide-line">
                    {d.verificationQueue.map((c) => (
                      <li key={c.id}>
                        <Link to={`/verification?captain=${c.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-highlight/50">
                          <PersonCell name={c.name} sub={<>منذ {fmtRelative(c.verification.submittedAt).replace('منذ ', '')} · {t.documentType[c.verification.documentType]}</>} />
                          <StatusBadge kind="verificationStatus" value={c.verification.status} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            {can('negotiations.view') && (
              <Section className="xl:col-span-2" title="أحدث الطلبات والتفاوض" subtitle="الاتفاق على السعر خطوة، والتأكيد النهائي خطوة منفصلة" actions={<Button size="small" variant="text" component={Link} to="/negotiations">{t.common.viewAll}</Button>} bodyClassName="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">أحدث الطلبات</caption>
                    <thead>
                      <tr className="border-b border-line text-xs text-ink-2s">
                        <th className="px-5 py-2.5 text-start font-bold">المرجع</th>
                        <th className="px-3 py-2.5 text-start font-bold">الخدمة</th>
                        <th className="px-3 py-2.5 text-start font-bold max-md:hidden">العميل</th>
                        <th className="px-3 py-2.5 text-start font-bold">المرحلة</th>
                        <th className="px-5 py-2.5 text-end font-bold">السعر الحالي</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.recentRequests.map((r) => (
                        <tr key={r.id} onClick={() => nav(`/negotiations/${r.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-highlight/50">
                          <td className="px-5 py-3"><IdText id={r.id} /><p className="text-[11px] text-ink-2">{fmtRelative(r.updatedAt)}</p></td>
                          <td className="px-3 py-3"><ServiceBadge service={r.service} short /></td>
                          <td className="px-3 py-3 max-md:hidden">{r.customerName}</td>
                          <td className="px-3 py-3"><StatusBadge kind="requestStage" value={r.stage} /></td>
                          <td className="px-5 py-3 text-end"><Money value={r.agreedPrice ?? r.currentAmount} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            )}
            {can('reports.view') && (
              <Section title="حوادث تشغيلية مفتوحة" subtitle="حسب الأولوية" actions={<Button size="small" variant="text" component={Link} to="/reports?status=active">{t.common.viewAll}</Button>} bodyClassName="p-0">
                <ul className="divide-y divide-line">
                  {d.incidents.map((r) => (
                    <li key={r.id}>
                      <Link to={`/reports/${r.id}`} className="flex flex-col gap-1.5 px-5 py-3 hover:bg-highlight/50">
                        <div className="flex items-center justify-between gap-2">
                          <IdText id={r.id} />
                          <StatusBadge kind="priority" value={r.priority} />
                        </div>
                        <p className="line-clamp-1 text-sm text-ink">{r.title}</p>
                        <p className="text-[11px] text-ink-2">{t.reportCategory[r.category]} · {fmtRelative(r.createdAt)}</p>
                      </Link>
                    </li>
                  ))}
                  {d.deliveryIssues.length > 0 && can('delivery.view') && (
                    <li className="bg-warning-bg/50 px-5 py-3">
                      <Link to="/delivery-issues" className="flex items-center justify-between gap-2 text-sm">
                        <span className="flex items-center gap-2 font-bold text-ink"><KeyRound className="size-4 text-warning-text" />{fmtNumber(d.deliveryIssues.length)} مشكلات في تأكيد التسليم</span>
                        <ArrowLeft className="size-4 text-ink-2" />
                      </Link>
                    </li>
                  )}
                </ul>
              </Section>
            )}
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            <Section className="xl:col-span-2" title="سجل النشاط" subtitle="أحدث الأحداث عبر المنصة">
              <ol className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                {d.activity.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.kind === 'report' ? 'bg-error' : a.kind === 'verification' ? 'bg-warning' : a.kind === 'booking' ? 'bg-success' : 'bg-action'}`} aria-hidden />
                    <div className="min-w-0">
                      {a.link ? <Link to={a.link} className="line-clamp-2 text-sm text-ink hover:text-action">{a.text}</Link> : <p className="text-sm text-ink">{a.text}</p>}
                      <p className="text-[11px] text-ink-2">{fmtRelative(a.at)}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Section>
            <Section title="إجراءات سريعة">
              <div className="grid grid-cols-2 gap-2.5">
                {quick.map((a) => (
                  <Link key={a.label} to={a.to} className="group flex flex-col gap-3 rounded-xl border border-line p-3.5 transition-colors hover:border-action/50 hover:bg-highlight/50">
                    <span className="grid size-9 place-items-center rounded-lg bg-highlight text-action transition-transform group-hover:scale-105"><a.icon className="size-[18px]" /></span>
                    <span className="text-sm font-bold text-ink">{a.label}</span>
                  </Link>
                ))}
              </div>
            </Section>
          </div>
        </>
      )}
    </Page>
  );
}

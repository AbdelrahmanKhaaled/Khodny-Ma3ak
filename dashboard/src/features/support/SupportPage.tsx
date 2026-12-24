import { useSearchParams, Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@mui/material';
import { MessagesSquare, Lock, Flag, ShieldAlert, Eye } from 'lucide-react';
import { services } from '@/services';
import type { ConversationRow } from '@/services/contracts';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useCan } from '@/store/authStore';
import { Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { Badge, PendingDecisionBadge, ProposedBadge, ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { IdText } from '@/components/ui/Text';
import { EmptyState, ErrorState, CardSkeleton } from '@/components/feedback/States';
import { fmtDateTime, fmtRelative, fmtTime } from '@/utils/format';
import { t } from '@/i18n';

const columns: Column<ConversationRow>[] = [
  { key: 'booking', header: 'الحجز', primary: true, render: (r) => <div><IdText id={r.bookingId} /><div className="mt-0.5"><ServiceBadge service={r.service} short /></div></div> },
  { key: 'parties', header: 'الأطراف', render: (r) => <div className="text-sm"><p>{r.customerName}</p><p className="text-xs text-ink-2">{r.captainName}</p></div> },
  { key: 'report', header: 'بلاغ مرتبط', render: (r) => (r.linkedReportId ? <Badge tone="warning" icon={<Flag className="size-3" />}><bdi dir="ltr">{r.linkedReportId}</bdi></Badge> : <span className="text-xs text-ink-2">—</span>) },
  { key: 'last', header: 'آخر رسالة', sortKey: 'lastMessageAt', render: (r) => <span className="text-xs text-ink-2s">{fmtRelative(r.lastMessageAt)}</span> },
  { key: 'access', header: 'المحتوى', render: (r) => (r.canReadContent ? <Badge tone="info" icon={<Eye className="size-3" />}>متاح للمراجعة</Badge> : <Badge tone="neutral" icon={<Lock className="size-3" />}>مقفل</Badge>) },
];

function ConversationViewer({ id, canRead }: { id: string; canRead: boolean }) {
  const q = useQuery({ queryKey: ['conversation', id, canRead], queryFn: () => services.support.get(id, canRead) });
  if (q.isError) return <div className="kh-card"><ErrorState onRetry={() => q.refetch()} /></div>;
  if (!q.data) return <CardSkeleton height={420} />;
  const { conversation: c, messages, report } = q.data;
  return (
    <Section
      title={<span className="flex items-center gap-2">محادثة الحجز <IdText id={c.bookingId} to={c.bookingId.startsWith('RD') ? `/rides/${c.bookingId}` : `/shipments/${c.bookingId}`} /></span>}
      subtitle={<>{c.customerName} ↔ {c.captainName} · {c.messagesCount} رسالة{c.readOnly ? ' · للقراءة فقط' : ''}</>}
      actions={report && <Button size="small" variant="outlined" startIcon={<Flag className="size-4" />} component={Link} to={`/reports/${report.id}`}>البلاغ {report.id}</Button>}
    >
      {report && <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><span className="text-ink-2">البلاغ المرتبط:</span><b>{report.title}</b><StatusBadge kind="reportStatus" value={report.status} /></div>}
      {messages ? (
        <>
          <Notice tone="warning" icon={<ShieldAlert className="size-5" />}>تم تسجيل اطلاعك على هذه المحادثة في سجل التدقيق. المحتوى متاح فقط لأنها مرتبطة ببلاغ ولديك صلاحية مراجعة المحادثات.</Notice>
          <ol className="mt-4 flex max-h-[520px] flex-col gap-3 overflow-y-auto rounded-xl bg-canvas p-4">
            {messages.map((m) => (
              <li key={m.id} className={`flex ${m.from === 'customer' ? 'justify-start' : m.from === 'captain' ? 'justify-end' : 'justify-center'}`}>
                {m.from === 'system' ? (
                  <span className="rounded-full bg-neutral-bg px-3 py-1 text-[11px] text-ink-2s">{m.text} · {fmtTime(m.at)}</span>
                ) : (
                  <div className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm ${m.from === 'customer' ? 'rounded-ss-sm bg-card ring-1 ring-line' : 'rounded-se-sm bg-highlight'}`}>
                    <p className="mb-0.5 text-[11px] font-bold text-ink-2s">{m.from === 'customer' ? c.customerName : c.captainName}</p>
                    <p className="leading-6 text-ink">{m.text}</p>
                    <p className="mt-1 text-[10px] text-ink-2">{fmtDateTime(m.at)}</p>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <EmptyState
          icon={Lock}
          title="محتوى المحادثة غير متاح"
          hint={!c.linkedReportId ? 'لا تطّلع الإدارة على المحادثات الخاصة إلا إذا ارتبطت ببلاغ. يمكن ربطها عبر إنشاء بلاغ على الحجز.' : 'دورك الحالي لا يملك صلاحية مراجعة محتوى المحادثات المرتبطة بالبلاغات.'}
        />
      )}
    </Section>
  );
}

export default function SupportPage() {
  const can = useCan();
  const canRead = can('support.conversations');
  const [sp, setSp] = useSearchParams();
  const q = useListQuery(['linked', 'state', 'service']);
  const list = usePaged(`support-${canRead}`, q.params, (p) => services.support.list(p, canRead));
  const selected = sp.get('conversation');
  return (
    <Page>
      <PageHeader
        title={t.nav.support}
        icon={<MessagesSquare className="size-5" />}
        description="محادثات العملاء والكباتن داخل الحجوزات. الإدارة لا تطّلع على المحتوى إلا للمحادثات المرتبطة ببلاغ وبصلاحية خاصة، ويُسجَّل كل اطلاع."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.support }]}
        badges={<><ProposedBadge title="سياسة اطلاع الإدارة على المحادثات مقترحة" /><PendingDecisionBadge dec="DEC-16" /></>}
      />
      <div className="mb-4"><PillTabs ariaLabel="ربط البلاغات" value={q.filters.linked ?? 'all'} onChange={(v) => q.setFilter('linked', v)} items={[{ value: 'all', label: 'كل المحادثات' }, { value: 'linked', label: 'مرتبطة ببلاغ' }, { value: 'unlinked', label: 'غير مرتبطة' }]} /></div>
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.1fr]">
        <div className="kh-card overflow-hidden">
          <FilterBar q={q} searchPlaceholder="رقم الحجز أو اسم الطرف أو البلاغ…">
            <FilterSelect label="الخدمة" value={q.filters.service} onChange={(v) => q.setFilter('service', v)} options={optionsFrom(t.services)} minWidth={120} />
            <FilterSelect label="الحالة" value={q.filters.state} onChange={(v) => q.setFilter('state', v)} options={[{ value: 'read_only', label: 'للقراءة فقط (مغلقة)' }, { value: 'open', label: 'مفتوحة' }]} minWidth={140} />
          </FilterBar>
          <DataTable caption="المحادثات" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} sort={q.sort} onSort={q.setSort} onRowClick={(r) => { const n = new URLSearchParams(sp); n.set('conversation', r.id); setSp(n, { replace: true }); }} rowTone={(r) => (r.id === selected ? 'bg-highlight' : undefined)} />
        </div>
        <div className="min-w-0 xl:sticky xl:top-[88px]">
          {selected ? <ConversationViewer id={selected} canRead={canRead} /> : <div className="kh-card"><EmptyState icon={MessagesSquare} title="اختر محادثة" hint="المحتوى يظهر فقط للمحادثات المرتبطة ببلاغ ولمن يملك الصلاحية." /></div>}
        </div>
      </div>
    </Page>
  );
}

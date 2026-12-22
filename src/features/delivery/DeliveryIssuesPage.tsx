import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, MenuItem, TextField } from '@mui/material';
import { KeyRound, ShieldOff, Flag, RefreshCcw, StickyNote, ExternalLink, CheckCircle2, XCircle } from 'lucide-react';
import { services } from '@/services';
import type { DeliveryIssueRow } from '@/services/contracts';
import type { DeliveryIssueStatus } from '@/types/domain';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useAdminNames } from '@/hooks/useAdminNames';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader } from '@/components/ui/Layout';
import { ConfirmDialog, DetailDrawer } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { Badge, PendingDecisionBadge, ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { IdText, PersonCell } from '@/components/ui/Text';
import { fmtDateTime, fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

const columns: Column<DeliveryIssueRow>[] = [
  { key: 'id', header: 'المشكلة', primary: true, render: (r) => <div><IdText id={r.id} /><p className="text-xs text-ink-2">شحنة <bdi dir="ltr">{r.shipmentId}</bdi></p></div> },
  { key: 'type', header: 'النوع', render: (r) => <span className="text-sm">{t.deliveryIssueType[r.type]}</span> },
  { key: 'service', header: 'الخدمة', hideBelow: 'xl', render: (r) => <ServiceBadge service={r.shipment.service} short /> },
  { key: 'parties', header: 'العميل · الكابتن', hideBelow: 'lg', render: (r) => <div className="text-sm"><p>{r.shipment.customerName}</p><p className="text-xs text-ink-2">{r.shipment.captainName}</p></div> },
  { key: 'attempts', header: 'المحاولات', sortKey: 'attempts', align: 'center', render: (r) => <span className="tabular font-bold">{r.attempts}</span> },
  { key: 'createdAt', header: 'منذ', sortKey: 'createdAt', render: (r) => <span className="text-xs text-ink-2s">{fmtRelative(r.createdAt)}</span> },
  { key: 'status', header: 'الحالة', render: (r) => <div className="flex flex-wrap gap-1"><StatusBadge kind="deliveryIssueStatus" value={r.status} />{r.reissueRequested && <Badge tone="outline">طلب إعادة إصدار</Badge>}</div> },
];

function IssueDrawer({ issue, onClose }: { issue: DeliveryIssueRow; onClose: () => void }) {
  const can = useCan();
  const nav = useNavigate();
  const { nameOf } = useAdminNames();
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<DeliveryIssueStatus>(issue.status);
  const [reissue, setReissue] = useState(false);
  const review = can('delivery.review');
  const s = issue.shipment;
  const save = useAction((a: { status: DeliveryIssueStatus; note?: string }) => services.deliveryIssues.setStatus(issue.id, a.status, a.note), { success: 'تم تحديث حالة المشكلة', onSuccess: () => setNote('') });
  const addNote = useAction((n: string) => services.deliveryIssues.addNote(issue.id, n), { success: 'تمت إضافة الملاحظة', onSuccess: () => setNote('') });
  const reissueReq = useAction((n: string) => services.deliveryIssues.requestReissue(issue.id, n), { success: 'تم تسجيل الطلب — لا يُصدر كود فعليًا في هذه النسخة', onSuccess: () => setReissue(false) });
  const link = useAction(() => services.deliveryIssues.linkReport(issue.id), { success: (rid) => `تم ربط البلاغ ${rid}`, onSuccess: (rid) => nav(`/reports/${rid}`) });
  const resolving = status === 'resolved' && issue.status !== 'resolved';

  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={<span className="flex items-center gap-2">مشكلة تأكيد التسليم <IdText id={issue.id} /></span>}
      subtitle={<span className="flex flex-wrap gap-2"><StatusBadge kind="deliveryIssueStatus" value={issue.status} /><Badge tone="neutral">{t.deliveryIssueType[issue.type]}</Badge></span>}
      footer={<Button variant="outlined" endIcon={<ExternalLink className="size-4" />} component={Link} to={`/shipments/${s.id}`}>فتح الشحنة</Button>}
    >
      <div className="flex flex-col gap-6">
        <Notice tone="warning" icon={<ShieldOff className="size-5" />} title="لا يوجد تجاوز لتأكيد التسليم">
          لا تستطيع الإدارة عرض الكود السري أو تأكيد التسليم يدويًا. تغيير حالة المشكلة لا يغيّر حالة الشحنة. آلية إعادة الإصدار والبديل عند تعذّر التحقق قرار معلّق (DEC-06).
        </Notice>
        <KeyValue items={[
          { label: 'الشحنة', value: <IdText id={s.id} to={`/shipments/${s.id}`} /> },
          { label: 'حالة الشحنة', value: <StatusBadge kind="shipmentStatus" value={s.status} /> },
          { label: 'المسار', value: s.route, full: true },
          { label: 'العميل', value: <PersonCell name={s.customerName} to={`/customers/${s.customerId}`} /> },
          { label: 'الكابتن', value: <PersonCell name={s.captainName} to={`/captains/${s.captainId}`} /> },
        ]} />
        <section>
          <h3 className="mb-2 font-bold text-ink">نتائج محاولات التحقق</h3>
          <ul className="flex flex-col gap-2">
            {s.deliveryAttempts.map((a, i) => (
              <li key={a.id} className="flex items-center justify-between rounded-lg bg-neutral-bg px-3 py-2 text-sm">
                <span className="flex items-center gap-2">{a.result === 'success' ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-error" />}محاولة {i + 1} · {fmtDateTime(a.at)}</span>
                <StatusBadge kind="attemptResult" value={a.result} />
              </li>
            ))}
            {!s.deliveryAttempts.length && <li className="text-sm text-ink-2">لا توجد محاولات مسجّلة.</li>}
          </ul>
        </section>
        {review ? (
          <section className="flex flex-col gap-3 rounded-xl border border-line p-4">
            <h3 className="font-bold text-ink">المراجعة</h3>
            <TextField select size="small" label="حالة المشكلة" value={status} onChange={(e) => setStatus(e.target.value as DeliveryIssueStatus)}>
              {Object.entries(t.deliveryIssueStatus).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
            </TextField>
            <TextField size="small" multiline minRows={2} label={resolving ? 'ملخص المعالجة (مطلوب)' : 'ملاحظة'} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button variant="contained" disabled={save.isPending || (status === issue.status && !note.trim()) || (resolving && note.trim().length < 5)} onClick={() => (status === issue.status ? addNote.mutate(note.trim()) : save.mutate({ status, note: note.trim() || undefined }))}>
                {status === issue.status ? <><StickyNote className="me-1.5 size-4" />إضافة ملاحظة</> : 'حفظ الحالة'}
              </Button>
              <Button variant="outlined" startIcon={<RefreshCcw className="size-4" />} disabled={issue.reissueRequested} onClick={() => setReissue(true)}>{issue.reissueRequested ? 'تم تسجيل طلب الإصدار' : 'تسجيل طلب إعادة إصدار'}</Button>
              {can('reports.manage') && (issue.linkedReportId
                ? <Button variant="text" startIcon={<Flag className="size-4" />} component={Link} to={`/reports/${issue.linkedReportId}`}>البلاغ {issue.linkedReportId}</Button>
                : <Button variant="text" startIcon={<Flag className="size-4" />} disabled={link.isPending} onClick={() => link.mutate(undefined)}>إنشاء بلاغ مرتبط</Button>)}
            </div>
          </section>
        ) : <p className="text-sm text-ink-2">{t.common.restrictedHint}</p>}
        <section>
          <h3 className="mb-2 font-bold text-ink">ملاحظات المراجعة</h3>
          {issue.reviewNotes.length ? (
            <ul className="flex flex-col gap-2">{[...issue.reviewNotes].reverse().map((n) => <li key={n.id} className="rounded-lg border border-line px-3 py-2 text-sm"><p className="text-ink">{n.text}</p><p className="mt-1 text-[11px] text-ink-2">{nameOf(n.by)} · {fmtDateTime(n.at)}</p></li>)}</ul>
          ) : <p className="text-sm text-ink-2">لا توجد ملاحظات.</p>}
        </section>
      </div>
      <ConfirmDialog
        open={reissue}
        title="تسجيل طلب إعادة إصدار الكود"
        body="يُسجَّل الطلب للمتابعة فقط. لن يُنشأ أو يُرسل أي كود — سياسة الإصدار والقناة والصلاحية بانتظار DEC-06."
        requireReason
        reasonLabel="سبب الطلب"
        confirmLabel="تسجيل الطلب"
        loading={reissueReq.isPending} error={reissueReq.error}
        onClose={() => setReissue(false)}
        onConfirm={(r) => reissueReq.mutate(r)}
      />
    </DetailDrawer>
  );
}

export default function DeliveryIssuesPage() {
  const [sp, setSp] = useSearchParams();
  const q = useListQuery(['status', 'type', 'service'], { defaults: { status: 'unresolved' } });
  const list = usePaged('delivery-issues', q.params, services.deliveryIssues.list);
  const issueId = sp.get('issue');
  const all = usePaged('delivery-issue-one', { search: issueId ?? '', pageSize: 50 }, services.deliveryIssues.list, !!issueId);
  const open = all.data?.items.find((i) => i.id === issueId);
  const setIssue = (id?: string) => { const n = new URLSearchParams(sp); if (id) n.set('issue', id); else n.delete('issue'); setSp(n, { replace: true }); };

  return (
    <Page>
      <PageHeader
        title={t.nav.deliveryIssues}
        icon={<KeyRound className="size-5" />}
        description="مراجعة حالات تعذّر التحقق من كود التسليم: محاولات خاطئة، كود منتهي، أو خدمة غير متاحة. نتائج فقط — بدون أكواد."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.deliveryIssues }]}
        badges={<PendingDecisionBadge dec="DEC-06" />}
      />
      <div className="mb-4">
        <PillTabs ariaLabel="حالة المشكلات" value={q.filters.status ?? 'all'} onChange={(v) => q.setFilter('status', v)} items={[
          { value: 'unresolved', label: 'غير محلولة' },
          ...optionsFrom(t.deliveryIssueStatus).map((o) => ({ value: o.value, label: o.label })),
        ]} />
      </div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="رقم المشكلة أو الشحنة أو الطرف…" actions={<ExportButton filename="delivery-issues" list={services.deliveryIssues.list} params={q.params} columns={[
          { header: 'المشكلة', value: (r) => r.id }, { header: 'الشحنة', value: (r) => r.shipmentId }, { header: 'النوع', value: (r) => t.deliveryIssueType[r.type] }, { header: 'المحاولات', value: (r) => r.attempts },
          { header: 'الحالة', value: (r) => t.deliveryIssueStatus[r.status] }, { header: 'بلاغ مرتبط', value: (r) => r.linkedReportId ?? '' }, { header: 'التاريخ', value: (r) => r.createdAt },
        ]} />}>
          <FilterSelect label="النوع" value={q.filters.type} onChange={(v) => q.setFilter('type', v)} options={optionsFrom(t.deliveryIssueType)} minWidth={150} />
          <FilterSelect label="الخدمة" value={q.filters.service} onChange={(v) => q.setFilter('service', v)} options={optionsFrom(t.services, ['local_shipping', 'international_shipping'])} minWidth={130} />
        </FilterBar>
        <DataTable caption="مشكلات تأكيد التسليم" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} sort={q.sort} onSort={q.setSort} onRowClick={(r) => setIssue(r.id)} />
      </div>
      {open && <IssueDrawer key={open.id + open.updatedAt} issue={open} onClose={() => setIssue(undefined)} />}
    </Page>
  );
}

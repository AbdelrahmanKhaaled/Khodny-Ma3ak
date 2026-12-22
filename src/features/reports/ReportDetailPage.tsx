import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Button, MenuItem, TextField } from '@mui/material';
import { MessagesSquare, KeyRound, ArrowLeft, StickyNote, CheckCircle2 } from 'lucide-react';
import { services } from '@/services';
import type { Priority, ReportStatus } from '@/types/domain';
import { useAction } from '@/hooks/useAction';
import { useAdminNames } from '@/hooks/useAdminNames';
import { useAuthStore, useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Ltr } from '@/components/ui/Text';
import { Timeline } from '@/components/domain/Blocks';
import { DetailGate } from '@/features/shared/DetailStates';
import { fmtDateTime, fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

export default function ReportDetailPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const me = useAuthStore((s) => s.admin);
  const { admins, nameOf } = useAdminNames();
  const [note, setNote] = useState('');
  const [resolveTo, setResolveTo] = useState<ReportStatus | null>(null);
  const [resolution, setResolution] = useState('');
  const q = useQuery({ queryKey: ['report', id], queryFn: () => services.reports.get(id) });
  const manage = can('reports.manage');
  const assign = useAction((a: string) => services.reports.assign(id, a), { success: 'تم إسناد البلاغ' });
  const prio = useAction((p: Priority) => services.reports.setPriority(id, p), { success: 'تم تحديث الأولوية' });
  const status = useAction((a: { s: ReportStatus; res?: string }) => services.reports.setStatus(id, a.s, a.res), { success: 'تم تحديث حالة البلاغ', onSuccess: () => { setResolveTo(null); setResolution(''); } });
  const addNote = useAction((n: string) => services.reports.addNote(id, n), { success: 'تمت إضافة الملاحظة', onSuccess: () => setNote('') });
  const crumbs = [{ label: t.nav.overview, to: '/' }, { label: t.nav.reports, to: '/reports' }, { label: id }];
  if (!q.data) return <Page><PageHeader title={<Ltr>{id}</Ltr>} crumbs={crumbs} /><DetailGate isLoading={q.isLoading} error={q.error} onRetry={() => q.refetch()} backTo="/reports" backLabel="العودة للبلاغات" /></Page>;
  const { report: r, linked, conversationId, issueId } = q.data;
  const closed = r.status === 'resolved' || r.status === 'closed';
  const changeStatus = (s: ReportStatus) => ((s === 'resolved' || s === 'closed') && !r.resolution ? setResolveTo(s) : status.mutate({ s }));

  return (
    <Page>
      <PageHeader
        crumbs={crumbs}
        title={<span className="flex flex-wrap items-center gap-2"><Ltr>{r.id}</Ltr><span className="text-ink-2">·</span>{r.title}</span>}
        badges={<><StatusBadge kind="reportStatus" value={r.status} /><StatusBadge kind="priority" value={r.priority} /></>}
        description={<>{t.reportCategory[r.category]} · أبلغ {r.reporterName} · {fmtDateTime(r.createdAt)} ({fmtRelative(r.createdAt)})</>}
      />
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-5">
          <Section title="الوصف"><p className="text-sm leading-7 text-ink">{r.description}</p>{r.resolution && <div className="mt-4"><Notice tone="success" icon={<CheckCircle2 className="size-5" />} title="ملخص الحل">{r.resolution}</Notice></div>}</Section>
          <Section title="السجلات المرتبطة">
            {linked.length ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {linked.map((l) => (
                  <li key={l.kind + l.id}>
                    <Link to={l.href} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 hover:border-action/50 hover:bg-highlight/50">
                      <div className="min-w-0"><p className="text-xs text-ink-2">{t.entityKind[l.kind]} · <Ltr>{l.id}</Ltr></p><p className="truncate text-sm font-bold text-ink">{l.title}</p>{l.subtitle && <p className="truncate text-xs text-ink-2">{l.subtitle}</p>}</div>
                      <ArrowLeft className="size-4 shrink-0 text-ink-2" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-2">لا توجد سجلات مرتبطة.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {conversationId && can('support.view') && <Button size="small" variant="outlined" startIcon={<MessagesSquare className="size-4" />} component={Link} to={`/support?conversation=${conversationId}`}>المحادثة المرتبطة</Button>}
              {issueId && can('delivery.view') && <Button size="small" variant="outlined" startIcon={<KeyRound className="size-4" />} component={Link} to={`/delivery-issues?issue=${issueId}`}>مشكلة تأكيد التسليم</Button>}
            </div>
          </Section>
          <Section title="ملاحظات داخلية" subtitle="لا تظهر للعميل أو الكابتن">
            {r.notes.length ? <ul className="mb-4 flex flex-col gap-2">{r.notes.map((n) => <li key={n.id} className="rounded-xl border border-line px-4 py-3"><p className="text-sm text-ink">{n.text}</p><p className="mt-1 text-[11px] text-ink-2">{nameOf(n.by)} · {fmtDateTime(n.at)}</p></li>)}</ul> : <p className="mb-4 text-sm text-ink-2">لا توجد ملاحظات بعد.</p>}
            {manage && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <TextField size="small" fullWidth multiline maxRows={4} placeholder="اكتب ملاحظة داخلية…" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button variant="contained" startIcon={<StickyNote className="size-4" />} disabled={note.trim().length < 3 || addNote.isPending} onClick={() => addNote.mutate(note.trim())}>إضافة</Button>
              </div>
            )}
          </Section>
        </div>
        <div className="flex flex-col gap-5">
          <Section title="الإدارة">
            {manage ? (
              <div className="flex flex-col gap-4">
                <TextField select size="small" label="الحالة" value={r.status} onChange={(e) => changeStatus(e.target.value as ReportStatus)} disabled={status.isPending}>
                  {Object.entries(t.reportStatus).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="الأولوية" value={r.priority} onChange={(e) => prio.mutate(e.target.value as Priority)} disabled={prio.isPending}>
                  {Object.entries(t.priority).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="المسؤول" value={r.assigneeId ?? ''} onChange={(e) => assign.mutate(e.target.value)} disabled={assign.isPending}>
                  <MenuItem value="" disabled>غير مُسند</MenuItem>
                  {admins.filter((a) => a.status === 'active').map((a) => <MenuItem key={a.id} value={a.id}>{a.name} · {a.roleName}</MenuItem>)}
                </TextField>
                {!r.assigneeId && me && <Button variant="outlined" size="small" onClick={() => assign.mutate(me.id)}>إسناد إليّ</Button>}
                {!closed && <Button variant="contained" color="success" startIcon={<CheckCircle2 className="size-4" />} onClick={() => setResolveTo('resolved')}>تسجيل الحل</Button>}
              </div>
            ) : (
              <KeyValue cols={1} items={[{ label: 'المسؤول', value: r.assigneeName ?? 'غير مُسند' }, { label: 'آخر تحديث', value: fmtDateTime(r.updatedAt) }]} />
            )}
            {!manage && <p className="mt-3 text-xs text-ink-2">{t.common.restrictedHint}</p>}
          </Section>
          <Section title="سجل البلاغ">
            <Timeline events={[...r.history].reverse()} />
          </Section>
          <p className="px-1 text-[11px] leading-5 text-ink-2">التعويض وصلاحية الإلغاء غير محسومين (DEC-09). البلاغ لا يغيّر حالة الشحنة أو الحجز تلقائيًا.</p>
          {r.reporter.role !== 'system' && <Badge tone="neutral">المُبلّغ: {r.reporter.role === 'customer' ? 'عميل' : 'كابتن'}</Badge>}
        </div>
      </div>
      <ConfirmDialog
        open={!!resolveTo}
        tone="primary"
        title={resolveTo === 'closed' ? 'إغلاق البلاغ' : 'تسجيل حل البلاغ'}
        body="ملخص الحل مطلوب ويُحفظ في سجل البلاغ والتدقيق."
        confirmLabel={resolveTo === 'closed' ? 'إغلاق' : 'تم الحل'}
        confirmDisabled={resolution.trim().length < 5}
        loading={status.isPending} error={status.error}
        onClose={() => setResolveTo(null)}
        onConfirm={() => { if (resolveTo) status.mutate({ s: resolveTo, res: resolution.trim() }); }}
      >
        <TextField autoFocus fullWidth multiline minRows={3} label="ملخص الحل" value={resolution} onChange={(e) => setResolution(e.target.value)} sx={{ mt: 2 }} error={!!resolution && resolution.trim().length < 5} helperText="5 أحرف على الأقل" />
      </ConfirmDialog>
    </Page>
  );
}

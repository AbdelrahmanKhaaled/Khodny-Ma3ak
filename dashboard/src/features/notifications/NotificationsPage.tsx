import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, FormControlLabel, IconButton, MenuItem, Switch, TextField, Tooltip } from '@mui/material';
import { Bell, Send, Plus, Pencil, Trash2, Smartphone, Users, Info } from 'lucide-react';
import { services } from '@/services';
import type { Audience, NotificationCampaign, NotificationTemplate } from '@/types/domain';
import { useListQuery, useDebounced } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { Notice, Page, PageHeader } from '@/components/ui/Layout';
import { ConfirmDialog, FormDialog } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { Badge } from '@/components/ui/Badge';
import { IdText } from '@/components/ui/Text';
import { CardSkeleton } from '@/components/feedback/States';
import { fmtDateTime, fmtNumber } from '@/utils/format';
import { t } from '@/i18n';

const AUDIENCES = Object.keys(t.audience) as Audience[];
const CATS: Record<NotificationTemplate['category'], string> = { operational: 'تشغيلي', account: 'الحساب', verification: 'التحقق', subscription: 'الاشتراك', package: 'الباقات', announcement: 'إعلان' };

const sendSchema = z.object({
  title: z.string().trim().min(4, 'العنوان 4 أحرف على الأقل').max(60, 'الحد الأقصى 60 حرفًا'),
  body: z.string().trim().min(10, 'النص 10 أحرف على الأقل').max(240, 'الحد الأقصى 240 حرفًا'),
  audience: z.enum(AUDIENCES as [Audience, ...Audience[]]),
  recipients: z.string(),
  schedule: z.boolean(),
  scheduleAt: z.string(),
}).superRefine((v, ctx) => {
  if (v.audience === 'specific' && !v.recipients.split(/[\s,،]+/).filter(Boolean).length) ctx.addIssue({ code: 'custom', path: ['recipients'], message: 'أدخل معرّف مستلم واحد على الأقل' });
  if (v.audience === 'specific' && v.recipients.split(/[\s,،]+/).filter(Boolean).some((x) => !/^(CU|CP)-\d{4}$/i.test(x))) ctx.addIssue({ code: 'custom', path: ['recipients'], message: 'استخدم معرّفات مثل CU-5001 أو CP-1001' });
  if (v.schedule && (!v.scheduleAt || new Date(v.scheduleAt).getTime() < Date.now())) ctx.addIssue({ code: 'custom', path: ['scheduleAt'], message: 'اختر وقتًا في المستقبل' });
});
type SendForm = z.infer<typeof sendSchema>;

function ComposeDialog({ open, onClose, templates }: { open: boolean; onClose: () => void; templates: NotificationTemplate[] }) {
  const { register, handleSubmit, watch, setValue, reset, formState: { errors } } = useForm<SendForm>({ resolver: zodResolver(sendSchema), defaultValues: { title: '', body: '', audience: 'all_captains', recipients: '', schedule: false, scheduleAt: '' } });
  useEffect(() => { if (open) reset(); }, [open, reset]);
  const v = watch();
  const ids = v.recipients.split(/[\s,،]+/).filter(Boolean).map((x) => x.toUpperCase());
  const dIds = useDebounced(ids.join(','), 300);
  const size = useQuery({ queryKey: ['audience', v.audience, dIds], queryFn: () => services.notifications.audienceSize(v.audience, dIds ? dIds.split(',') : []), enabled: open });
  const send = useAction((f: SendForm) => services.notifications.send({ title: f.title, body: f.body, audience: f.audience, recipientIds: f.audience === 'specific' ? ids : undefined, scheduleAt: f.schedule ? new Date(f.scheduleAt).toISOString() : undefined }), {
    success: (c) => (c.status === 'scheduled' ? `تمت جدولة الإشعار ${c.id}` : `تم الإرسال التجريبي إلى ${fmtNumber(c.recipientsCount)} مستلم`),
    onSuccess: onClose,
  });
  return (
    <FormDialog error={send.error}
      open={open}
      onClose={onClose}
      maxWidth="md"
      title="إرسال إشعار"
      subtitle="إشعارات داخل التطبيق (محاكاة) — لا يُرسل أي إشعار فوري أو رسالة SMS حقيقية."
      onSubmit={handleSubmit((f) => send.mutate(f))}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" startIcon={<Send className="size-4" />} disabled={send.isPending}>{v.schedule ? 'جدولة' : 'إرسال'}</Button></>}
    >
      <div className="grid gap-5 md:grid-cols-[1fr_280px]">
        <div className="flex flex-col gap-4">
          {templates.length > 0 && (
            <TextField select size="small" label="البدء من قالب (اختياري)" value="" onChange={(e) => { const tp = templates.find((x) => x.id === e.target.value); if (tp) { setValue('title', tp.title, { shouldValidate: true }); setValue('body', tp.body, { shouldValidate: true }); setValue('audience', tp.audience); } }}>
              {templates.map((tp) => <MenuItem key={tp.id} value={tp.id}>{tp.name}</MenuItem>)}
            </TextField>
          )}
          <TextField label="العنوان" {...register('title')} error={!!errors.title} helperText={errors.title?.message ?? `${v.title.length}/60`} />
          <TextField label="النص" multiline minRows={3} {...register('body')} error={!!errors.body} helperText={errors.body?.message ?? `${v.body.length}/240`} />
          <TextField select label="الجمهور" value={v.audience} {...register('audience')}>{AUDIENCES.map((a) => <MenuItem key={a} value={a}>{t.audience[a]}</MenuItem>)}</TextField>
          {v.audience === 'specific' && <TextField label="معرّفات المستلمين" placeholder="CU-5001, CP-1001" {...register('recipients')} error={!!errors.recipients} helperText={errors.recipients?.message ?? 'افصل بفاصلة أو مسافة'} slotProps={{ htmlInput: { dir: 'ltr' } }} />}
          <FormControlLabel control={<Switch checked={v.schedule} onChange={(e) => setValue('schedule', e.target.checked)} />} label="جدولة لوقت لاحق" />
          {v.schedule && <TextField type="datetime-local" label="وقت الإرسال" {...register('scheduleAt')} error={!!errors.scheduleAt} helperText={errors.scheduleAt?.message} slotProps={{ inputLabel: { shrink: true } }} />}
        </div>
        <div className="flex flex-col gap-3">
          <p className="text-xs font-bold text-ink-2s">معاينة</p>
          <div className="rounded-[22px] border border-line bg-canvas p-3">
            <div className="rounded-2xl bg-card p-3 shadow-[0_4px_16px_-8px_rgba(9,31,51,.25)]">
              <div className="mb-1 flex items-center gap-2 text-[11px] text-ink-2"><Smartphone className="size-3.5" />خدني معاك · الآن</div>
              <p className="text-sm font-bold text-ink">{v.title || 'عنوان الإشعار'}</p>
              <p className="mt-1 text-xs leading-5 text-ink-2s">{v.body || 'نص الإشعار يظهر هنا…'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-highlight px-3 py-2.5 text-sm"><Users className="size-4 text-action" />المستلمون المتوقعون: <b className="tabular">{size.data === undefined ? '…' : fmtNumber(size.data)}</b></div>
          <Notice tone="neutral" icon={<Info className="size-5" />}>لا تُرسل الإشعارات للمستلم المجهول ولا تتضمن أكواد تسليم أو بيانات حساسة.</Notice>
        </div>
      </div>
    </FormDialog>
  );
}

function TemplateDialog({ tpl, onClose }: { tpl: NotificationTemplate | 'new' | null; onClose: () => void }) {
  const base = tpl && tpl !== 'new' ? tpl : undefined;
  const [f, setF] = useState({ name: base?.name ?? '', title: base?.title ?? '', body: base?.body ?? '', audience: base?.audience ?? ('all_customers' as Audience), category: base?.category ?? ('announcement' as NotificationTemplate['category']) });
  const save = useAction(() => services.notifications.saveTemplate({ id: base?.id ?? `NT-${Date.now().toString(36).toUpperCase().slice(-4)}`, ...f }), { success: 'تم حفظ القالب', onSuccess: onClose });
  const valid = f.name.trim().length >= 3 && f.title.trim().length >= 4 && f.body.trim().length >= 10;
  return (
    <FormDialog error={save.error} open={!!tpl} onClose={onClose} title={base ? 'تعديل قالب' : 'قالب إشعار جديد'} onSubmit={() => { if (valid) save.mutate(undefined); }} actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={!valid || save.isPending}>{t.common.save}</Button></>}>
      <TextField label="اسم القالب" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} helperText="3 أحرف على الأقل" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField select label="التصنيف" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as NotificationTemplate['category'] })}>{Object.entries(CATS).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
        <TextField select label="الجمهور الافتراضي" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as Audience })}>{AUDIENCES.map((a) => <MenuItem key={a} value={a}>{t.audience[a]}</MenuItem>)}</TextField>
      </div>
      <TextField label="العنوان" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} helperText="4 أحرف على الأقل" />
      <TextField label="النص" multiline minRows={3} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} helperText="10 أحرف على الأقل" />
    </FormDialog>
  );
}

export default function NotificationsPage() {
  const can = useCan();
  const canSend = can('notifications.send');
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState<'campaigns' | 'templates'>('campaigns');
  const q = useListQuery(['status', 'audience']);
  const list = usePaged('campaigns', q.params, services.notifications.campaigns);
  const templates = useQuery({ queryKey: ['notification-templates'], queryFn: () => services.notifications.templates() });
  const [editTpl, setEditTpl] = useState<NotificationTemplate | 'new' | null>(null);
  const [delTpl, setDelTpl] = useState<NotificationTemplate | null>(null);
  const del = useAction((id: string) => services.notifications.deleteTemplate(id), { success: 'تم حذف القالب', onSuccess: () => setDelTpl(null) });
  const composeOpen = sp.get('action') === 'new' && canSend;
  const setCompose = (o: boolean) => { const n = new URLSearchParams(sp); if (o) n.set('action', 'new'); else n.delete('action'); setSp(n, { replace: true }); };

  const columns: Column<NotificationCampaign & { createdByName: string }>[] = [
    { key: 'title', header: 'الإشعار', primary: true, render: (r) => <div className="max-w-[360px]"><p className="font-bold text-ink">{r.title}</p><p className="line-clamp-1 text-xs text-ink-2">{r.body}</p></div> },
    { key: 'audience', header: 'الجمهور', render: (r) => <span className="text-sm">{t.audience[r.audience]}</span> },
    { key: 'count', header: 'المستلمون', sortKey: 'recipientsCount', align: 'center', render: (r) => <span className="tabular font-bold">{fmtNumber(r.recipientsCount)}</span> },
    { key: 'read', header: 'نسبة القراءة', hideBelow: 'lg', render: (r) => (r.readRate === undefined ? <span className="text-ink-2">—</span> : <span className="tabular">{Math.round(r.readRate * 100)}%</span>) },
    { key: 'when', header: 'التوقيت', sortKey: 'createdAt', render: (r) => <span className="text-xs text-ink-2s">{r.status === 'scheduled' ? `مجدول ${fmtDateTime(r.scheduledFor)}` : fmtDateTime(r.sentAt ?? r.createdAt)}</span> },
    { key: 'by', header: 'بواسطة', hideBelow: 'xl', render: (r) => <span className="text-sm">{r.createdByName}</span> },
    { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'sent' ? 'success' : r.status === 'scheduled' ? 'info' : 'neutral'} dot>{r.status === 'sent' ? 'أُرسل (تجريبي)' : r.status === 'scheduled' ? 'مجدول' : 'مسودة'}</Badge> },
  ];

  return (
    <Page>
      <PageHeader
        title={t.nav.notifications}
        icon={<Bell className="size-5" />}
        description="إشعارات داخل التطبيق للعملاء والكباتن: إرسال فوري أو مجدول وقوالب جاهزة. القنوات الحقيقية (Push/SMS) غير مفعّلة في هذه النسخة."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.notifications }]}
        actions={canSend && <Button variant="contained" startIcon={<Send className="size-4" />} onClick={() => setCompose(true)}>إرسال إشعار</Button>}
      />
      <div className="mb-4"><PillTabs value={tab} onChange={setTab} ariaLabel="أقسام الإشعارات" items={[{ value: 'campaigns', label: 'الإشعارات المرسلة', count: list.data?.total }, { value: 'templates', label: 'القوالب', count: templates.data?.length }]} /></div>
      {tab === 'campaigns' ? (
        <div className="kh-card overflow-hidden">
          <FilterBar q={q} searchPlaceholder="عنوان أو نص الإشعار…" actions={<ExportButton filename="notifications" list={services.notifications.campaigns} params={q.params} columns={[
            { header: 'المعرّف', value: (r) => r.id }, { header: 'العنوان', value: (r) => r.title }, { header: 'الجمهور', value: (r) => t.audience[r.audience] }, { header: 'المستلمون', value: (r) => r.recipientsCount }, { header: 'الحالة', value: (r) => r.status }, { header: 'التاريخ', value: (r) => r.sentAt ?? r.scheduledFor ?? r.createdAt },
          ]} />}>
            <FilterSelect label="الحالة" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={[{ value: 'sent', label: 'مرسلة' }, { value: 'scheduled', label: 'مجدولة' }]} minWidth={120} />
            <FilterSelect label="الجمهور" value={q.filters.audience} onChange={(v) => q.setFilter('audience', v)} options={optionsFrom(t.audience)} minWidth={160} />
          </FilterBar>
          <DataTable caption="الإشعارات" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} sort={q.sort} onSort={q.setSort} />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {!templates.data ? [0, 1, 2].map((i) => <CardSkeleton key={i} height={170} />) : templates.data.map((tp) => (
            <article key={tp.id} className="kh-card flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div><h3 className="font-bold text-ink">{tp.name}</h3><IdText id={tp.id} className="text-xs" /></div>
                <Badge tone="neutral">{CATS[tp.category]}</Badge>
              </div>
              <p className="mt-3 text-sm font-bold text-ink-2s">{tp.title}</p>
              <p className="mt-1 line-clamp-3 flex-1 text-sm leading-6 text-ink-2">{tp.body}</p>
              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs text-ink-2">{t.audience[tp.audience]}</span>
                {canSend && (
                  <div className="flex gap-1">
                    <Tooltip title={t.common.edit}><IconButton size="small" aria-label={`تعديل ${tp.name}`} onClick={() => setEditTpl(tp)}><Pencil className="size-4" /></IconButton></Tooltip>
                    <Tooltip title={t.common.delete}><IconButton size="small" aria-label={`حذف ${tp.name}`} sx={{ color: 'error.main' }} onClick={() => setDelTpl(tp)}><Trash2 className="size-4" /></IconButton></Tooltip>
                  </div>
                )}
              </div>
            </article>
          ))}
          {canSend && <button type="button" onClick={() => setEditTpl('new')} className="flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong text-ink-2s hover:border-action hover:text-action"><Plus className="size-6" /><span className="font-bold">قالب جديد</span></button>}
        </div>
      )}
      <ComposeDialog open={composeOpen} onClose={() => setCompose(false)} templates={templates.data ?? []} />
      <TemplateDialog key={editTpl === 'new' ? 'new' : editTpl?.id ?? 'none'} tpl={editTpl} onClose={() => setEditTpl(null)} />
      <ConfirmDialog open={!!delTpl} tone="error" title="حذف القالب" body={`سيُحذف القالب «${delTpl?.name ?? ''}». الإشعارات المرسلة سابقًا لا تتأثر.`} confirmLabel={t.common.delete} loading={del.isPending} error={del.error} onClose={() => setDelTpl(null)} onConfirm={() => { if (delTpl) del.mutate(delTpl.id); }} />
    </Page>
  );
}

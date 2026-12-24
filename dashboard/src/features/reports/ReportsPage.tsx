import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, IconButton, MenuItem, TextField } from '@mui/material';
import { Flag, Plus, X } from 'lucide-react';
import { services } from '@/services';
import type { EntityKind, EntityLink, ReportCategory, Priority } from '@/types/domain';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useAdminNames } from '@/hooks/useAdminNames';
import { useCan } from '@/store/authStore';
import { Page, PageHeader } from '@/components/ui/Layout';
import { FormDialog } from '@/components/ui/Overlays';
import { DataTable } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { Ltr } from '@/components/ui/Text';
import { reportColumns } from '@/features/shared/columns';
import { t } from '@/i18n';

const LINK_KINDS: EntityKind[] = ['shipment', 'ride', 'trip', 'customer', 'captain', 'request'];
const ID_PATTERN: Record<string, RegExp> = { shipment: /^KM-\d{5}$/, ride: /^RD-\d{4}$/, trip: /^TR-\d{4}$/, customer: /^CU-\d{4}$/, captain: /^CP-\d{4}$/, request: /^(KM-\d{5}|RD-\d{4})$/ };

const schema = z.object({
  title: z.string().trim().min(5, 'العنوان 5 أحرف على الأقل').max(120),
  description: z.string().trim().min(10, 'صف المشكلة في 10 أحرف على الأقل'),
  category: z.enum(Object.keys(t.reportCategory) as [ReportCategory, ...ReportCategory[]]),
  priority: z.enum(['low', 'medium', 'high', 'critical']),
});
type Form = z.infer<typeof schema>;

function NewReportDialog({ open, onClose, presetLink }: { open: boolean; onClose: () => void; presetLink?: EntityLink }) {
  const nav = useNavigate();
  const [links, setLinks] = useState<EntityLink[]>([]);
  const [kind, setKind] = useState<EntityKind>('shipment');
  const [ref, setRef] = useState('');
  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { title: '', description: '', category: 'other', priority: 'medium' } });
  useEffect(() => { if (open) { reset(); setLinks(presetLink ? [presetLink] : []); setRef(''); } }, [open, presetLink, reset]);
  const refOk = ID_PATTERN[kind]?.test(ref.trim().toUpperCase());
  const create = useAction((v: Form) => services.reports.create({ ...v, priority: v.priority as Priority, links }), { success: (id) => `تم إنشاء البلاغ ${id}`, onSuccess: (id) => { onClose(); nav(`/reports/${id}`); } });
  return (
    <FormDialog error={create.error}
      open={open}
      onClose={onClose}
      title="تسجيل بلاغ جديد"
      subtitle="بلاغ تشغيلي يُتابَع من فريق الإدارة ويُسجَّل في سجل التدقيق."
      onSubmit={handleSubmit((v) => create.mutate(v))}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={create.isPending}>{create.isPending ? t.common.loading : 'إنشاء البلاغ'}</Button></>}
    >
      <TextField label="العنوان" {...register('title')} error={!!errors.title} helperText={errors.title?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField select label="التصنيف" value={watch('category')} {...register('category')}>{Object.entries(t.reportCategory).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
        <TextField select label="الأولوية" value={watch('priority')} {...register('priority')}>{Object.entries(t.priority).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
      </div>
      <TextField label="الوصف" multiline minRows={3} {...register('description')} error={!!errors.description} helperText={errors.description?.message} />
      <div>
        <p className="mb-2 text-xs text-ink-2s">السجلات المرتبطة</p>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {links.map((l) => (
            <span key={l.kind + l.id} className="inline-flex items-center gap-1 rounded-full bg-highlight px-2.5 py-1 text-xs font-bold text-action">
              {t.entityKind[l.kind]} <Ltr>{l.id}</Ltr>
              <IconButton size="small" aria-label={`إزالة ${l.id}`} onClick={() => setLinks((s) => s.filter((x) => x !== l))} sx={{ p: 0.25 }}><X className="size-3" /></IconButton>
            </span>
          ))}
          {!links.length && <span className="text-xs text-ink-2">لا توجد روابط بعد</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <TextField select size="small" value={kind} onChange={(e) => setKind(e.target.value as EntityKind)} sx={{ minWidth: 110 }} aria-label="نوع السجل">{LINK_KINDS.map((k) => <MenuItem key={k} value={k}>{t.entityKind[k]}</MenuItem>)}</TextField>
          <TextField size="small" placeholder={kind === 'shipment' ? 'KM-10245' : kind === 'trip' ? 'TR-2041' : kind === 'ride' ? 'RD-3104' : kind === 'customer' ? 'CU-5001' : kind === 'captain' ? 'CP-1001' : 'KM-10245'} value={ref} onChange={(e) => setRef(e.target.value)} error={!!ref && !refOk} helperText={ref && !refOk ? 'صيغة المرجع غير صحيحة' : ' '} slotProps={{ htmlInput: { dir: 'ltr' } }} />
          <Button variant="outlined" size="small" sx={{ height: 40 }} disabled={!refOk} onClick={() => { setLinks((s) => [...s, { kind, id: ref.trim().toUpperCase() }]); setRef(''); }}>ربط</Button>
        </div>
      </div>
    </FormDialog>
  );
}

export default function ReportsPage() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const can = useCan();
  const { admins } = useAdminNames();
  const q = useListQuery(['status', 'category', 'priority', 'assignee', 'link']);
  const list = usePaged('reports', q.params, services.reports.list);
  const newOpen = sp.get('action') === 'new' && can('reports.manage');
  const linkParam = sp.get('link');
  const presetLink = linkParam ? ({ kind: linkParam.split(':')[0] as EntityKind, id: linkParam.split(':')[1] }) : undefined;
  const closeNew = () => { const n = new URLSearchParams(sp); n.delete('action'); n.delete('link'); setSp(n, { replace: true }); };
  return (
    <Page>
      <PageHeader
        title={t.nav.reports}
        icon={<Flag className="size-5" />}
        description="بلاغات وشكاوى مرتبطة بالشحنات والتوصيلات والرحلات والأطراف: إسناد، ملاحظات داخلية، أولوية، ومسار حل موثّق."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.reports }]}
        actions={can('reports.manage') && <Button variant="contained" startIcon={<Plus className="size-4" />} onClick={() => setSp((p) => { const n = new URLSearchParams(p); n.set('action', 'new'); return n; }, { replace: true })}>بلاغ جديد</Button>}
      />
      <div className="mb-4">
        <PillTabs ariaLabel="حالة البلاغات" value={q.filters.status ?? 'all'} onChange={(v) => q.setFilter('status', v)} items={[
          { value: 'all', label: 'الكل' }, { value: 'active', label: 'نشطة' }, ...optionsFrom(t.reportStatus),
        ]} />
      </div>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="رقم البلاغ أو العنوان أو مرجع مرتبط…" actions={<ExportButton filename="reports" list={services.reports.list} params={q.params} columns={[
          { header: 'البلاغ', value: (r) => r.id }, { header: 'العنوان', value: (r) => r.title }, { header: 'التصنيف', value: (r) => t.reportCategory[r.category] }, { header: 'الأولوية', value: (r) => t.priority[r.priority] },
          { header: 'الحالة', value: (r) => t.reportStatus[r.status] }, { header: 'المسؤول', value: (r) => r.assigneeName ?? '' }, { header: 'المُبلِّغ', value: (r) => r.reporterName }, { header: 'مرتبط بـ', value: (r) => r.links.map((l) => l.id).join(' ') }, { header: 'التاريخ', value: (r) => r.createdAt },
        ]} />}>
          <FilterSelect label="التصنيف" value={q.filters.category} onChange={(v) => q.setFilter('category', v)} options={optionsFrom(t.reportCategory)} minWidth={150} />
          <FilterSelect label="الأولوية" value={q.filters.priority} onChange={(v) => q.setFilter('priority', v)} options={optionsFrom(t.priority)} minWidth={120} />
          <FilterSelect label="المسؤول" value={q.filters.assignee} onChange={(v) => q.setFilter('assignee', v)} options={[{ value: 'me', label: 'مسندة إليّ' }, { value: 'unassigned', label: 'غير مسندة' }, ...admins.filter((a) => a.status === 'active').map((a) => ({ value: a.id, label: a.name }))]} minWidth={140} />
        </FilterBar>
        <DataTable caption="البلاغات" columns={reportColumns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} onRowClick={(r) => nav(`/reports/${r.id}`)} />
      </div>
      <NewReportDialog open={newOpen} onClose={closeNew} presetLink={presetLink} />
    </Page>
  );
}

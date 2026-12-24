import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Autocomplete, Button, FormControlLabel, IconButton, MenuItem, Switch, TextField, Tooltip } from '@mui/material';
import { Gift, Plus, CalendarPlus, Ban, Pencil, Info, Infinity as InfinityIcon } from 'lucide-react';
import { services } from '@/services';
import type { CustomerRow, PackageRow } from '@/services/contracts';
import type { PackageTemplate } from '@/types/domain';
import { useListQuery, useDebounced } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { Notice, Page, PageHeader } from '@/components/ui/Layout';
import { ConfirmDialog, FormDialog } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { Badge, PendingDecisionBadge, ProposedBadge, ServiceBadge } from '@/components/ui/Badge';
import { Ltr } from '@/components/ui/Text';
import { CardSkeleton } from '@/components/feedback/States';
import { packageColumns } from '@/features/shared/columns';
import { fmtDate } from '@/utils/format';
import { SERVICES } from '@/types/domain';
import { t } from '@/i18n';

const today = () => new Date().toISOString().slice(0, 10);

const activateSchema = z.object({
  customer: z.custom<CustomerRow | null>().refine((v) => !!v, 'اختر عميلًا'),
  templateId: z.string().min(1, 'اختر قالب الباقة'),
  startDate: z.string().min(1, t.common.required).refine((v) => v >= today(), 'لا يمكن أن يبدأ التفعيل في الماضي'),
  unlimited: z.boolean(),
  usageLimit: z.coerce.number<number>().int('رقم صحيح').min(1, 'استخدام واحد على الأقل').max(500, 'الحد الأقصى 500'),
  validityDays: z.coerce.number<number>().int('رقم صحيح').min(1, 'يوم واحد على الأقل').max(365, 'الحد الأقصى 365 يومًا'),
  note: z.string().max(200, 'الحد الأقصى 200 حرف').optional(),
});
type ActivateInput = z.input<typeof activateSchema>;
type ActivateForm = z.output<typeof activateSchema>;

function CustomerPicker({ value, onChange, error, helperText }: { value: CustomerRow | null; onChange: (c: CustomerRow | null) => void; error?: boolean; helperText?: string }) {
  const [input, setInput] = useState('');
  const dq = useDebounced(input, 250);
  const opts = useQuery({ queryKey: ['customer-picker', dq], queryFn: () => services.customers.list({ search: dq, pageSize: 20, filters: { status: 'active' } }) });
  return (
    <Autocomplete
      value={value}
      onChange={(_, v) => onChange(v)}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      options={opts.data?.items ?? []}
      loading={opts.isFetching}
      filterOptions={(x) => x}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(o) => `${o.name} — ${o.id}`}
      renderOption={(props, o) => {
        const { key, ...rest } = props as typeof props & { key: string };
        return (
          <li key={key} {...rest}>
            <div className="flex w-full items-center justify-between gap-2">
              <span><b>{o.name}</b> <Ltr className="text-xs text-ink-2">{o.id}</Ltr></span>
              {o.packageStatus !== 'none' && <Badge tone={['active', 'near_expiry'].includes(o.packageStatus) ? 'warning' : 'neutral'}>{t.packageStatus[o.packageStatus]}</Badge>}
            </div>
          </li>
        );
      }}
      noOptionsText="لا يوجد عملاء نشطون مطابقون"
      renderInput={(p) => <TextField {...p} label="العميل" error={error} helperText={helperText} />}
    />
  );
}

function ActivateDialog({ open, onClose, templates, presetCustomerId }: { open: boolean; onClose: () => void; templates: PackageTemplate[]; presetCustomerId?: string }) {
  const active = templates.filter((x) => x.active);
  const { control, register, handleSubmit, watch, setValue, reset, formState: { errors } } = useForm<ActivateInput, unknown, ActivateForm>({
    resolver: zodResolver(activateSchema),
    defaultValues: { customer: null, templateId: '', startDate: today(), unlimited: false, usageLimit: 10, validityDays: 30, note: '' },
  });
  const preset = useQuery({ queryKey: ['customer', presetCustomerId], queryFn: () => services.customers.get(presetCustomerId!), enabled: open && !!presetCustomerId });
  useEffect(() => { if (open) reset({ customer: null, templateId: '', startDate: today(), unlimited: false, usageLimit: 10, validityDays: 30, note: '' }); }, [open, reset]);
  useEffect(() => { if (preset.data) setValue('customer', preset.data.customer); }, [preset.data, setValue]);
  const tplId = watch('templateId');
  useEffect(() => {
    const tpl = templates.find((x) => x.id === tplId);
    if (!tpl) return;
    setValue('unlimited', tpl.usageLimit === null);
    setValue('usageLimit', tpl.usageLimit ?? 1);
    setValue('validityDays', tpl.validityDays);
  }, [tplId, templates, setValue]);
  const unlimited = watch('unlimited');
  const act = useAction((v: ActivateForm) => services.packages.activate({ customerId: v.customer!.id, templateId: v.templateId, startDate: new Date(`${v.startDate}T09:00:00`).toISOString(), usageLimit: v.unlimited ? null : v.usageLimit, validityDays: v.validityDays, note: v.note || undefined }), {
    success: (r) => `تم تفعيل ${r.templateName} للعميل ${r.customerName}`,
    onSuccess: onClose,
  });
  return (
    <FormDialog error={act.error}
      open={open}
      onClose={onClose}
      title="تفعيل باقة لعميل"
      subtitle="تفعيل إداري — الباقة امتياز استخدام ولا تُشترى من التطبيق ولا تغطي تكلفة النقل."
      onSubmit={handleSubmit((v) => act.mutate(v))}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={act.isPending}>{act.isPending ? t.common.loading : 'تفعيل الباقة'}</Button></>}
    >
      <Controller control={control} name="customer" render={({ field }) => <CustomerPicker value={field.value} onChange={field.onChange} error={!!errors.customer} helperText={errors.customer?.message} />} />
      <TextField select label="قالب الباقة" defaultValue="" {...register('templateId')} value={tplId} error={!!errors.templateId} helperText={errors.templateId?.message}>
        {active.map((x) => <MenuItem key={x.id} value={x.id}>{x.name} · {x.usageLimit ?? t.common.unlimited} استخدام / {x.validityDays} يوم</MenuItem>)}
      </TextField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField type="date" label="تاريخ البدء" {...register('startDate')} error={!!errors.startDate} helperText={errors.startDate?.message} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today() } }} />
        <TextField type="number" label="مدة الصلاحية (يوم)" {...register('validityDays')} error={!!errors.validityDays} helperText={errors.validityDays?.message} />
      </div>
      <div className="grid items-center gap-4 sm:grid-cols-2">
        <TextField type="number" label="حد الاستخدام" disabled={unlimited} {...register('usageLimit')} error={!!errors.usageLimit && !unlimited} helperText={!unlimited ? errors.usageLimit?.message : 'غير محدود'} />
        <Controller control={control} name="unlimited" render={({ field }) => <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="استخدام غير محدود" />} />
      </div>
      <TextField label="ملاحظة داخلية (اختياري)" multiline minRows={2} {...register('note')} error={!!errors.note} helperText={errors.note?.message} />
      <Notice tone="info" icon={<Info className="size-5" />}>لا يمكن تفعيل باقة لعميل لديه باقة فعّالة أو لحساب موقوف. ما يحدث عند انتهاء الباقة أو بدونها قرار معلّق (DEC-01).</Notice>
    </FormDialog>
  );
}

const tplSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(3, 'الاسم 3 أحرف على الأقل'),
  description: z.string().trim().min(5, 'أضف وصفًا مختصرًا'),
  unlimited: z.boolean(),
  usageLimit: z.coerce.number<number>().int().min(1, 'استخدام واحد على الأقل'),
  validityDays: z.coerce.number<number>().int().min(1).max(365),
  services: z.array(z.enum(['local_shipping', 'international_shipping', 'passenger_rides'])).min(1, 'اختر خدمة واحدة على الأقل'),
  active: z.boolean(),
});
type TplForm = z.infer<typeof tplSchema>;

function TemplateDialog({ tpl, onClose }: { tpl: PackageTemplate | 'new' | null; onClose: () => void }) {
  const isNew = tpl === 'new';
  const base = tpl && tpl !== 'new' ? tpl : undefined;
  const { register, handleSubmit, control, watch, reset, formState: { errors } } = useForm<TplForm>({ resolver: zodResolver(tplSchema) });
  useEffect(() => {
    if (tpl) reset({ id: base?.id ?? `PK-${Date.now().toString(36).toUpperCase().slice(-4)}`, name: base?.name ?? '', description: base?.description ?? '', unlimited: base ? base.usageLimit === null : false, usageLimit: base?.usageLimit ?? 10, validityDays: base?.validityDays ?? 30, services: base?.services ?? [...SERVICES], active: base?.active ?? true });
  }, [tpl, base, reset]);
  const save = useAction((v: TplForm) => services.packages.saveTemplate({ id: v.id, name: v.name, description: v.description, usageLimit: v.unlimited ? null : v.usageLimit, validityDays: v.validityDays, services: v.services, active: v.active, createdAt: base?.createdAt }), { success: 'تم حفظ قالب الباقة', onSuccess: onClose });
  const unlimited = watch('unlimited');
  return (
    <FormDialog error={save.error}
      open={!!tpl}
      onClose={onClose}
      title={isNew ? 'قالب باقة جديد' : 'تعديل قالب الباقة'}
      subtitle="التعديل يؤثر على التفعيلات الجديدة فقط."
      onSubmit={handleSubmit((v) => save.mutate(v))}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={save.isPending}>{t.common.save}</Button></>}
    >
      <TextField label="اسم الباقة" {...register('name')} error={!!errors.name} helperText={errors.name?.message} />
      <TextField label="الوصف" multiline minRows={2} {...register('description')} error={!!errors.description} helperText={errors.description?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField type="number" label="حد الاستخدام" disabled={unlimited} {...register('usageLimit')} error={!!errors.usageLimit && !unlimited} helperText={!unlimited && errors.usageLimit?.message} />
        <TextField type="number" label="الصلاحية (يوم)" {...register('validityDays')} error={!!errors.validityDays} helperText={errors.validityDays?.message} />
      </div>
      <Controller control={control} name="unlimited" render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="استخدام غير محدود" />} />
      <Controller control={control} name="services" render={({ field }) => (
        <div>
          <p className="mb-2 text-xs text-ink-2s">الخدمات المشمولة</p>
          <div className="flex flex-wrap gap-2">
            {SERVICES.map((s) => {
              const on = field.value?.includes(s);
              return <button key={s} type="button" aria-pressed={on} onClick={() => field.onChange(on ? field.value.filter((x) => x !== s) : [...(field.value ?? []), s])} className={`rounded-full border px-3 py-1.5 text-sm font-bold ${on ? 'border-action bg-highlight text-action' : 'border-line text-ink-2s'}`}>{t.services[s]}</button>;
            })}
          </div>
          {errors.services && <p className="mt-1 text-xs text-error">{errors.services.message}</p>}
        </div>
      )} />
      <Controller control={control} name="active" render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="القالب متاح للتفعيل" />} />
    </FormDialog>
  );
}

export default function PackagesPage() {
  const [sp, setSp] = useSearchParams();
  const can = useCan();
  const manage = can('packages.manage');
  const [tab, setTab] = useState<'activations' | 'templates'>('activations');
  const q = useListQuery(['status', 'template', 'customer']);
  const list = usePaged('packages', q.params, services.packages.activations);
  const templates = useQuery({ queryKey: ['package-templates'], queryFn: () => services.packages.templates() });
  const [editTpl, setEditTpl] = useState<PackageTemplate | 'new' | null>(null);
  const [extend, setExtend] = useState<PackageRow | null>(null);
  const [days, setDays] = useState(15);
  const [deact, setDeact] = useState<PackageRow | null>(null);
  const activateOpen = sp.get('action') === 'activate' && manage;
  const closeActivate = () => { const n = new URLSearchParams(sp); n.delete('action'); setSp(n, { replace: true }); };
  const extendA = useAction((a: { id: string; days: number }) => services.packages.extend(a.id, a.days), { success: 'تم تمديد صلاحية الباقة', onSuccess: () => setExtend(null) });
  const deactA = useAction((a: { id: string; reason: string }) => services.packages.deactivate(a.id, a.reason), { success: 'تم إلغاء تفعيل الباقة', onSuccess: () => setDeact(null) });

  const columns: Column<PackageRow>[] = [
    ...packageColumns,
    ...(manage ? [{
      key: 'actions', header: t.common.actions, align: 'end' as const, mobileHidden: false, render: (r: PackageRow) => (['active', 'near_expiry', 'exhausted'].includes(r.status) ? (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Tooltip title="تمديد الصلاحية"><IconButton size="small" aria-label={`تمديد ${r.id}`} onClick={() => { setDays(15); setExtend(r); }}><CalendarPlus className="size-4" /></IconButton></Tooltip>
          <Tooltip title="إلغاء التفعيل"><IconButton size="small" aria-label={`إلغاء تفعيل ${r.id}`} onClick={() => setDeact(r)} sx={{ color: 'error.main' }}><Ban className="size-4" /></IconButton></Tooltip>
        </div>
      ) : <span className="text-xs text-ink-2">—</span>),
    }] : []),
  ];

  return (
    <Page>
      <PageHeader
        title={t.nav.packages}
        icon={<Gift className="size-5" />}
        description="امتيازات استخدام تُفعَّل إداريًا للعملاء — لا شراء داخل التطبيق ولا تغطي تكاليف النقل. الإيراد يأتي من اشتراكات الكباتن فقط."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.packages }]}
        badges={<PendingDecisionBadge dec="DEC-01" />}
        actions={manage && <Button variant="contained" startIcon={<Plus className="size-4" />} onClick={() => setSp((p) => { const n = new URLSearchParams(p); n.set('action', 'activate'); return n; }, { replace: true })}>تفعيل باقة</Button>}
      />
      <div className="mb-4"><PillTabs value={tab} onChange={setTab} ariaLabel="أقسام الباقات" items={[{ value: 'activations', label: 'تفعيلات العملاء', count: list.data?.total }, { value: 'templates', label: 'قوالب الباقات', count: templates.data?.length }]} /></div>

      {tab === 'activations' ? (
        <div className="kh-card overflow-hidden">
          <FilterBar q={q} searchPlaceholder="اسم العميل أو رقم التفعيل…" actions={<ExportButton filename="customer-packages" list={services.packages.activations} params={q.params} columns={[
            { header: 'التفعيل', value: (r) => r.id }, { header: 'العميل', value: (r) => r.customerName }, { header: 'الباقة', value: (r) => r.templateName }, { header: 'المستخدم', value: (r) => r.used },
            { header: 'الحد', value: (r) => r.usageLimit ?? 'غير محدود' }, { header: 'التفعيل', value: (r) => r.activatedAt }, { header: 'الانتهاء', value: (r) => r.expiresAt }, { header: 'الحالة', value: (r) => t.packageStatus[r.status] }, { header: 'فعّلها', value: (r) => r.activatedByName },
          ]} />}>
            <FilterSelect label="الحالة" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={optionsFrom(t.packageStatus)} minWidth={140} />
            <FilterSelect label="القالب" value={q.filters.template} onChange={(v) => q.setFilter('template', v)} options={(templates.data ?? []).map((x) => ({ value: x.id, label: x.name }))} minWidth={150} />
          </FilterBar>
          <DataTable caption="تفعيلات الباقات" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {!templates.data ? Array.from({ length: 3 }).map((_, i) => <CardSkeleton key={i} height={200} />) : templates.data.map((x) => (
            <article key={x.id} className={`kh-card flex flex-col p-5 ${x.active ? '' : 'opacity-70'}`}>
              <div className="flex items-start justify-between gap-2">
                <div><h3 className="text-base font-bold text-ink">{x.name}</h3><Ltr className="text-xs text-ink-2">{x.id}</Ltr></div>
                <div className="flex items-center gap-1">
                  <Badge tone={x.active ? 'success' : 'neutral'} dot>{x.active ? 'متاح' : 'غير متاح'}</Badge>
                  {manage && <IconButton size="small" aria-label={`تعديل ${x.name}`} onClick={() => setEditTpl(x)}><Pencil className="size-4" /></IconButton>}
                </div>
              </div>
              <p className="mt-2 flex-1 text-sm leading-6 text-ink-2s">{x.description}</p>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-neutral-bg p-2"><p className="text-[11px] text-ink-2">الاستخدام</p><p className="font-extrabold text-ink">{x.usageLimit ?? <InfinityIcon className="mx-auto size-5" aria-label="غير محدود" />}</p></div>
                <div className="rounded-lg bg-neutral-bg p-2"><p className="text-[11px] text-ink-2">الصلاحية</p><p className="font-extrabold text-ink">{x.validityDays} يوم</p></div>
                <div className="rounded-lg bg-neutral-bg p-2"><p className="text-[11px] text-ink-2">فعّالة الآن</p><p className="font-extrabold text-ink">{x.activeCount}</p></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">{x.services.map((s) => <ServiceBadge key={s} service={s} short />)}</div>
              <p className="mt-3 text-[11px] text-ink-2">{x.totalActivations} تفعيل إجمالي · أُنشئ {fmtDate(x.createdAt)}</p>
            </article>
          ))}
          {manage && (
            <button type="button" onClick={() => setEditTpl('new')} className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong text-ink-2s hover:border-action hover:text-action">
              <Plus className="size-6" /><span className="font-bold">قالب جديد</span><ProposedBadge />
            </button>
          )}
        </div>
      )}

      {templates.data && <ActivateDialog open={activateOpen} onClose={closeActivate} templates={templates.data} presetCustomerId={sp.get('customer') ?? undefined} />}
      <TemplateDialog tpl={editTpl} onClose={() => setEditTpl(null)} />
      <ConfirmDialog
        open={!!extend}
        title={`تمديد صلاحية ${extend?.templateName ?? ''}`}
        body={<>للعميل {extend?.customerName}. تنتهي حاليًا {fmtDate(extend?.expiresAt)}.</>}
        confirmLabel="تمديد"
        loading={extendA.isPending} error={extendA.error}
        onClose={() => setExtend(null)}
        onConfirm={() => { if (extend) extendA.mutate({ id: extend.id, days }); }}
      >
        <TextField select fullWidth label="مدة التمديد" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ mt: 2 }}>
          {[7, 15, 30, 60].map((d) => <MenuItem key={d} value={d}>{d} يوم</MenuItem>)}
        </TextField>
      </ConfirmDialog>
      <ConfirmDialog
        open={!!deact}
        tone="error"
        title="إلغاء تفعيل الباقة"
        body={<>سيتوقف امتياز {deact?.templateName} للعميل {deact?.customerName} فورًا. لا توجد مبالغ مستردة لأن الباقات لا تُشترى.</>}
        confirmLabel="إلغاء التفعيل"
        requireReason
        loading={deactA.isPending} error={deactA.error}
        onClose={() => setDeact(null)}
        onConfirm={(reason) => { if (deact) deactA.mutate({ id: deact.id, reason }); }}
      />
    </Page>
  );
}

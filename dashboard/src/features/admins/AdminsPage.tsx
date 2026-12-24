import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, FormControlLabel, IconButton, MenuItem, Switch, TextField, Tooltip } from '@mui/material';
import { ShieldCheck, UserPlus, Pencil, Lock, Plus, Users, KeyRound, ScrollText, Ban, RotateCcw, Info } from 'lucide-react';
import { services } from '@/services';
import type { AdminRow, AuditRow } from '@/services/contracts';
import type { Permission, Role } from '@/types/domain';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useAuthStore, useCan } from '@/store/authStore';
import { Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog, FormDialog } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { ExportButton, FilterBar, FilterSelect, PillTabs } from '@/components/data/Filters';
import { Badge, ProposedBadge } from '@/components/ui/Badge';
import { IdText, Ltr, PersonCell } from '@/components/ui/Text';
import { AccessDenied, CardSkeleton } from '@/components/feedback/States';
import { fmtDateTime, fmtNumber, fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

/* ---------------- Permission catalogue (grouped, labelled) ---------------- */
const PERM_GROUPS: { label: string; perms: [Permission, string][] }[] = [
  { label: 'الرئيسية والتحليلات', perms: [['overview.view', 'عرض لوحة المتابعة'], ['analytics.view', 'عرض التحليلات'], ['analytics.export', 'تصدير CSV']] },
  { label: 'المستخدمون', perms: [['customers.view', 'عرض العملاء'], ['customers.manage', 'إدارة العملاء (إيقاف/كشف الهاتف)'], ['captains.view', 'عرض الكباتن'], ['captains.manage', 'إدارة الكباتن'], ['verification.view', 'عرض طلبات التحقق'], ['verification.review', 'مراجعة واعتماد التحقق']] },
  { label: 'العمليات', perms: [['trips.view', 'عرض الرحلات'], ['shipments.view', 'عرض الشحنات'], ['shipments.receiver', 'كشف بيانات المستلم (مسجّل)'], ['rides.view', 'عرض التوصيلات'], ['negotiations.view', 'عرض الطلبات والتفاوض'], ['tracking.view', 'مركز التتبع'], ['delivery.view', 'عرض مشكلات التسليم'], ['delivery.review', 'متابعة مشكلات التسليم']] },
  { label: 'الإيرادات والباقات', perms: [['packages.view', 'عرض باقات العملاء'], ['packages.manage', 'تفعيل/تمديد الباقات'], ['subscriptions.view', 'عرض الاشتراكات'], ['subscriptions.manage', 'إدارة الاشتراكات والخطط']] },
  { label: 'الجودة والدعم', perms: [['reports.view', 'عرض البلاغات'], ['reports.manage', 'إدارة البلاغات'], ['ratings.view', 'عرض التقييمات'], ['ratings.moderate', 'إشراف التقييمات'], ['support.view', 'عرض المحادثات (بيانات وصفية)'], ['support.conversations', 'قراءة محادثات مرتبطة ببلاغ'], ['notifications.view', 'عرض الإشعارات'], ['notifications.send', 'إرسال الإشعارات']] },
  { label: 'المنصة', perms: [['masterdata.view', 'عرض البيانات الأساسية'], ['masterdata.manage', 'تعديل البيانات الأساسية'], ['admins.view', 'عرض المدراء والأدوار'], ['admins.manage', 'إدارة المدراء والصلاحيات'], ['audit.view', 'سجل التدقيق'], ['settings.view', 'عرض الإعدادات'], ['settings.manage', 'تعديل الإعدادات']] },
];
const PERM_COUNT = PERM_GROUPS.reduce((a, g) => a + g.perms.length, 0);
const ACTION_PREFIXES: Record<string, string> = {
  verification: 'التحقق', package: 'الباقات', subscription: 'الاشتراكات', plan: 'خطط الاشتراك', report: 'البلاغات', delivery_issue: 'مشكلات التسليم',
  rating: 'التقييمات', notification: 'الإشعارات', notification_template: 'قوالب الإشعارات', masterdata: 'البيانات الأساسية', admin: 'المدراء', role: 'الأدوار', settings: 'الإعدادات', booking: 'الحجوزات',
};
const ENTITY_HREF: Record<string, string> = { shipment: '/shipments/', captain: '/captains/', customer: '/customers/', trip: '/trips/', report: '/reports/', ride: '/rides/', request: '/negotiations/' };

/* ---------------- Admin dialog ---------------- */
const adminSchema = z.object({
  name: z.string().trim().min(4, 'الاسم 4 أحرف على الأقل'),
  email: z.email('بريد إلكتروني غير صالح').trim().toLowerCase(),
  phone: z.string().trim().regex(/^01[0125]\d{8}$/, 'رقم مصري من 11 رقمًا يبدأ بـ 01'),
  roleId: z.string().min(1, 'اختر الدور'),
  twoFactor: z.boolean(),
});
type AdminForm = z.infer<typeof adminSchema>;

function AdminDialog({ admin, roles, onClose }: { admin: AdminRow | 'new' | null; roles: Role[]; onClose: () => void }) {
  const base = admin && admin !== 'new' ? admin : undefined;
  const { register, handleSubmit, watch, setValue, reset, formState: { errors } } = useForm<AdminForm>({ resolver: zodResolver(adminSchema) });
  useEffect(() => {
    if (admin) reset({ name: base?.name ?? '', email: base?.email ?? '', phone: base?.phone ?? '', roleId: base?.roleId ?? 'customer_support', twoFactor: base?.twoFactor ?? true });
  }, [admin, base, reset]);
  const save = useAction((f: AdminForm) => services.admins.save({ id: base?.id ?? `AD-${String(Date.now()).slice(-4)}`, status: base?.status ?? 'active', lastLoginAt: base?.lastLoginAt, createdAt: base?.createdAt, ...f }), {
    success: base ? 'تم حفظ بيانات المدير' : 'تمت إضافة المدير (دعوة تجريبية — لا يُرسل بريد)',
    onSuccess: onClose,
  });
  const roleId = watch('roleId');
  return (
    <FormDialog error={save.error}
      open={!!admin}
      onClose={onClose}
      title={base ? 'تعديل مدير' : 'إضافة مدير'}
      subtitle="بيانات وهمية للعرض. لا يتم إنشاء حساب حقيقي ولا إرسال كلمة مرور."
      onSubmit={handleSubmit((f) => save.mutate(f))}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={save.isPending}>{t.common.save}</Button></>}
    >
      <TextField label="الاسم" {...register('name')} error={!!errors.name} helperText={errors.name?.message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="البريد الإلكتروني" {...register('email')} error={!!errors.email} helperText={errors.email?.message} slotProps={{ htmlInput: { dir: 'ltr' } }} />
        <TextField label="الهاتف" {...register('phone')} error={!!errors.phone} helperText={errors.phone?.message} slotProps={{ htmlInput: { dir: 'ltr', inputMode: 'tel' } }} />
      </div>
      <TextField select label="الدور" value={roleId ?? ''} {...register('roleId')} error={!!errors.roleId} helperText={errors.roleId?.message ?? roles.find((r) => r.id === roleId)?.description} disabled={base?.id === 'AD-01'}>
        {roles.map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
      </TextField>
      <FormControlLabel control={<Switch checked={!!watch('twoFactor')} onChange={(e) => setValue('twoFactor', e.target.checked)} />} label={<span className="flex items-center gap-2">التحقق بخطوتين <ProposedBadge /></span>} />
    </FormDialog>
  );
}

/* ---------------- Role dialog ---------------- */
function RoleDialog({ open, roles, onClose, onCreated }: { open: boolean; roles: Role[]; onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ name: '', description: '', copyFrom: 'reports_viewer' });
  const valid = f.name.trim().length >= 3 && !roles.some((r) => r.name === f.name.trim());
  const id = `role_${Date.now().toString(36)}`;
  const save = useAction(() => services.admins.saveRole({ id, name: f.name.trim(), description: f.description.trim() || 'دور مخصص', permissions: [...(roles.find((r) => r.id === f.copyFrom)?.permissions ?? ['overview.view'])], system: false }), {
    success: 'تم إنشاء الدور', onSuccess: () => { onCreated(id); onClose(); setF({ name: '', description: '', copyFrom: 'reports_viewer' }); },
  });
  return (
    <FormDialog error={save.error} open={open} onClose={onClose} title="دور جديد" subtitle="ابدأ من صلاحيات دور قائم ثم عدّلها من المصفوفة." onSubmit={() => { if (valid) save.mutate(undefined); }}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={!valid || save.isPending}>{t.common.save}</Button></>}>
      <TextField label="اسم الدور" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} helperText="3 أحرف على الأقل وغير مكرر" autoFocus />
      <TextField label="الوصف" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <TextField select label="نسخ الصلاحيات من" value={f.copyFrom} onChange={(e) => setF({ ...f, copyFrom: e.target.value })}>
        {roles.filter((r) => r.id !== 'super_admin').map((r) => <MenuItem key={r.id} value={r.id}>{r.name}</MenuItem>)}
      </TextField>
    </FormDialog>
  );
}

/* ---------------- Tabs ---------------- */
function AdminsTab({ roles }: { roles: Role[] }) {
  const can = useCan();
  const canManage = can('admins.manage');
  const me = useAuthStore((s) => s.admin);
  const q = useListQuery(['role', 'status']);
  const list = usePaged('admins', q.params, services.admins.list);
  const [edit, setEdit] = useState<AdminRow | 'new' | null>(null);
  const [toggle, setToggle] = useState<AdminRow | null>(null);
  const setStatus = useAction((a: AdminRow) => services.admins.setStatus(a.id, a.status === 'active' ? 'disabled' : 'active'), { success: (_, a) => (a.status === 'active' ? `تم تعطيل ${a.name}` : `تم تفعيل ${a.name}`), onSuccess: () => setToggle(null) });

  const columns: Column<AdminRow>[] = [
    { key: 'name', header: 'المدير', primary: true, sortKey: 'name', render: (r) => <PersonCell name={r.name} sub={<Ltr>{r.email}</Ltr>} /> },
    { key: 'role', header: 'الدور', render: (r) => <Badge tone={r.roleId === 'super_admin' ? 'brand' : 'outline'}>{r.roleName}</Badge> },
    { key: '2fa', header: 'خطوتان', align: 'center', hideBelow: 'lg', render: (r) => <Badge tone={r.twoFactor ? 'success' : 'neutral'}>{r.twoFactor ? 'مفعّل' : 'غير مفعّل'}</Badge> },
    { key: 'last', header: 'آخر دخول', sortKey: 'lastLoginAt', render: (r) => <span className="text-xs text-ink-2s">{r.lastLoginAt ? fmtRelative(r.lastLoginAt) : '—'}</span> },
    { key: 'status', header: 'الحالة', render: (r) => <Badge tone={r.status === 'active' ? 'success' : 'error'} dot>{r.status === 'active' ? 'نشط' : 'معطّل'}</Badge> },
    {
      key: 'actions', header: <span className="sr-only">{t.common.actions}</span>, align: 'end',
      render: (r) => canManage ? (
        <div className="flex justify-end gap-1">
          <Tooltip title={t.common.edit}><IconButton size="small" aria-label={`تعديل ${r.name}`} onClick={() => setEdit(r)}><Pencil className="size-4" /></IconButton></Tooltip>
          {r.id !== 'AD-01' && r.id !== me?.id && (
            <Tooltip title={r.status === 'active' ? 'تعطيل' : 'تفعيل'}><IconButton size="small" aria-label={`${r.status === 'active' ? 'تعطيل' : 'تفعيل'} ${r.name}`} sx={{ color: r.status === 'active' ? 'error.main' : 'success.main' }} onClick={() => setToggle(r)}>{r.status === 'active' ? <Ban className="size-4" /> : <RotateCcw className="size-4" />}</IconButton></Tooltip>
          )}
        </div>
      ) : null,
    },
  ];
  return (
    <>
      <div className="kh-card overflow-hidden">
        <FilterBar q={q} searchPlaceholder="اسم أو بريد المدير…" actions={<>
          <ExportButton filename="admins" list={services.admins.list} params={q.params} columns={[{ header: 'المعرّف', value: (r) => r.id }, { header: 'الاسم', value: (r) => r.name }, { header: 'البريد', value: (r) => r.email }, { header: 'الدور', value: (r) => r.roleName }, { header: 'الحالة', value: (r) => r.status }, { header: 'آخر دخول', value: (r) => r.lastLoginAt }]} />
          {canManage && <Button size="small" variant="contained" startIcon={<UserPlus className="size-4" />} onClick={() => setEdit('new')}>إضافة مدير</Button>}
        </>}>
          <FilterSelect label="الدور" value={q.filters.role} onChange={(v) => q.setFilter('role', v)} options={roles.map((r) => ({ value: r.id, label: r.name }))} minWidth={180} />
          <FilterSelect label="الحالة" value={q.filters.status} onChange={(v) => q.setFilter('status', v)} options={[{ value: 'active', label: 'نشط' }, { value: 'disabled', label: 'معطّل' }]} minWidth={120} />
        </FilterBar>
        <DataTable caption="المدراء" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} rowTone={(r) => (r.status === 'disabled' ? 'opacity-60' : undefined)} />
      </div>
      <AdminDialog admin={edit} roles={roles} onClose={() => setEdit(null)} />
      <ConfirmDialog
        open={!!toggle}
        tone={toggle?.status === 'active' ? 'error' : 'primary'}
        title={toggle?.status === 'active' ? 'تعطيل مدير' : 'تفعيل مدير'}
        body={toggle?.status === 'active' ? `لن يتمكن ${toggle.name} من تسجيل الدخول للوحة حتى يُعاد تفعيله.` : `سيستعيد ${toggle?.name ?? ''} الوصول حسب دوره.`}
        confirmLabel={toggle?.status === 'active' ? 'تعطيل' : 'تفعيل'}
        loading={setStatus.isPending} error={setStatus.error}
        onClose={() => setToggle(null)}
        onConfirm={() => { if (toggle) setStatus.mutate(toggle); }}
      />
    </>
  );
}

function RolesTab({ roles }: { roles: (Role & { members: number })[] }) {
  const can = useCan();
  const canManage = can('admins.manage');
  const [sel, setSel] = useState(roles[1]?.id ?? roles[0]?.id);
  const [newRole, setNewRole] = useState(false);
  const role = roles.find((r) => r.id === sel) ?? roles[0];
  const setPerm = useAction((a: { perm: Permission; on: boolean }) => services.admins.setPermission(role.id, a.perm, a.on), { success: (_, a) => `${a.on ? 'تم منح' : 'تم سحب'} الصلاحية` });
  const locked = role?.id === 'super_admin' || !canManage;
  if (!role) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <div className="flex flex-col gap-2">
        {roles.map((r) => (
          <button key={r.id} type="button" onClick={() => setSel(r.id)} aria-pressed={r.id === role.id}
            className={`kh-card flex items-start gap-3 p-4 text-start transition-colors ${r.id === role.id ? '!border-action ring-1 ring-action' : 'hover:border-line-strong'}`}>
            <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${r.id === role.id ? 'bg-action text-white' : 'bg-highlight text-action'}`}><KeyRound className="size-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-ink">{r.name}</span>
              <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-ink-2"><span><span className="tabular">{fmtNumber(r.members)}</span> عضو</span><span><span className="tabular">{fmtNumber(r.permissions.length)}</span>/{PERM_COUNT} صلاحية</span></span>
            </span>
            {r.system && <Lock className="mt-1 size-3.5 text-ink-2" aria-label="دور نظامي" />}
          </button>
        ))}
        {canManage && <Button variant="outlined" startIcon={<Plus className="size-4" />} onClick={() => setNewRole(true)}>دور جديد</Button>}
      </div>
      <Section
        title={role.name}
        subtitle={role.description}
        actions={<>{role.system && <Badge tone="neutral" icon={<Lock className="size-3" />}>دور نظامي</Badge>}<Badge tone="info"><Ltr className="tabular">{`${fmtNumber(role.permissions.length)} / ${PERM_COUNT}`}</Ltr></Badge></>}
      >
        {role.id === 'super_admin' && <div className="mb-4"><Notice tone="neutral" icon={<Lock className="size-5" />}>صلاحيات المدير العام ثابتة ولا يمكن تعديلها لضمان وجود حساب قادر على إدارة المنصة دائمًا.</Notice></div>}
        {!canManage && <div className="mb-4"><Notice tone="neutral" icon={<Info className="size-5" />}>عرض فقط — تعديل الصلاحيات يتطلب صلاحية «إدارة المدراء والصلاحيات».</Notice></div>}
        <div className="grid gap-4 xl:grid-cols-2">
          {PERM_GROUPS.map((g) => (
            <fieldset key={g.label} className="rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-bold text-ink-2s">{g.label}</legend>
              <ul className="flex flex-col">
                {g.perms.map(([p, label]) => {
                  const on = role.permissions.includes(p);
                  return (
                    <li key={p} className="flex items-center justify-between gap-3 py-1.5">
                      <span className="min-w-0">
                        <span className="block text-sm text-ink">{label}</span>
                        <Ltr className="text-[11px] text-ink-2">{p}</Ltr>
                      </span>
                      <Switch size="small" checked={on} disabled={locked || setPerm.isPending} onChange={(e) => setPerm.mutate({ perm: p, on: e.target.checked })} slotProps={{ input: { 'aria-label': `${label} — ${role.name}` } }} />
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ))}
        </div>
        <p className="mt-4 text-xs leading-5 text-ink-2">تتطابق الصلاحيات مع عناصر الواجهة: القوائم والأزرار والإجراءات تُخفى أو تُعطّل حسب دور المدير. يمكن للمدير العام معاينة الواجهة بدور آخر من قائمة الحساب («عرض كدور»). الأدوار هنا مقترح تشغيلي (DEC-18) ويجب فرضها في الخادم.</p>
      </Section>
      <RoleDialog open={newRole} roles={roles} onClose={() => setNewRole(false)} onCreated={setSel} />
    </div>
  );
}

function AuditTab({ admins }: { admins: { id: string; name: string }[] }) {
  const q = useListQuery(['actor', 'action'], { pageSize: 20 });
  const list = usePaged('audit', q.params, services.admins.audit);
  const columns: Column<AuditRow>[] = [
    { key: 'at', header: 'الوقت', sortKey: 'at', render: (r) => <span className="tabular whitespace-nowrap text-xs text-ink-2s">{fmtDateTime(r.at)}</span> },
    { key: 'summary', header: 'الإجراء', primary: true, render: (r) => <div className="max-w-[440px]"><p className="text-sm text-ink">{r.summary}</p><Ltr className="text-[11px] text-ink-2">{r.action}</Ltr></div> },
    { key: 'actor', header: 'المنفّذ', render: (r) => <span className="text-sm">{r.actorName}</span> },
    { key: 'entity', header: 'السجل', render: (r) => <IdText id={r.entity.id} to={ENTITY_HREF[r.entity.kind] ? `${ENTITY_HREF[r.entity.kind]}${r.entity.id}` : undefined} /> },
  ];
  return (
    <div className="kh-card overflow-hidden">
      <FilterBar q={q} searchPlaceholder="ابحث في الملخص أو المعرّف…" actions={<ExportButton filename="audit-log" list={services.admins.audit} params={q.params} columns={[{ header: 'الوقت', value: (r) => r.at }, { header: 'المنفّذ', value: (r) => r.actorName }, { header: 'الإجراء', value: (r) => r.action }, { header: 'السجل', value: (r) => `${r.entity.kind}:${r.entity.id}` }, { header: 'الملخص', value: (r) => r.summary }]} />}>
        <FilterSelect label="المنفّذ" value={q.filters.actor} onChange={(v) => q.setFilter('actor', v)} options={admins.map((a) => ({ value: a.id, label: a.name }))} minWidth={160} />
        <FilterSelect label="الوحدة" value={q.filters.action} onChange={(v) => q.setFilter('action', v)} options={Object.entries(ACTION_PREFIXES).map(([value, label]) => ({ value, label }))} minWidth={160} />
      </FilterBar>
      <DataTable caption="سجل التدقيق" columns={columns} rows={list.data?.items} rowKey={(r) => r.id} total={list.data?.total} loading={list.isFetching} error={list.error} onRetry={() => list.refetch()} page={q.page} pageSize={q.pageSize} onPage={q.setPage} onPageSize={q.setPageSize} sort={q.sort} onSort={q.setSort} dense />
      <p className="border-t border-line px-5 py-3 text-xs text-ink-2">السجل للقراءة فقط ولا يمكن تعديله أو حذفه. يشمل كل إجراء إداري وعمليات كشف البيانات المقنّعة وقراءة المحادثات.</p>
    </div>
  );
}

type Tab = 'admins' | 'roles' | 'audit';
export default function AdminsPage() {
  const can = useCan();
  const [sp, setSp] = useSearchParams();
  const allowed = useMemo(() => (['admins', 'roles', 'audit'] as Tab[]).filter((x) => (x === 'audit' ? can('audit.view') : can('admins.view'))), [can]);
  const requested = sp.get('tab') as Tab | null;
  const tab: Tab = requested && allowed.includes(requested) ? requested : allowed[0];
  const setTab = (v: Tab) => setSp(new URLSearchParams({ tab: v }), { replace: true });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => services.admins.roles(), enabled: can('admins.view') || can('audit.view') });
  const admins = useQuery({ queryKey: ['admins', 'all-names'], queryFn: () => services.admins.list({ page: 1, pageSize: 500 }), enabled: tab === 'audit' });

  if (!allowed.length) return <Page><AccessDenied /></Page>;
  const labels: Record<Tab, string> = { admins: 'المدراء', roles: 'الأدوار والصلاحيات', audit: 'سجل التدقيق' };
  const icons: Record<Tab, React.ReactNode> = { admins: <Users className="size-5" />, roles: <KeyRound className="size-5" />, audit: <ScrollText className="size-5" /> };

  return (
    <Page>
      <PageHeader
        title={t.nav.admins}
        icon={<ShieldCheck className="size-5" />}
        description="حسابات فريق الإدارة، الأدوار التجريبية الستة ومصفوفة الصلاحيات، وسجل التدقيق لكل إجراء. المصادقة هنا تجريبية وليست أمانًا إنتاجيًا."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.admins }]}
        badges={<ProposedBadge />}
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <PillTabs value={tab} onChange={setTab} ariaLabel="أقسام الإدارة" items={allowed.map((v) => ({ value: v, label: labels[v], count: v === 'roles' ? roles.data?.length : undefined }))} />
        <span className="flex items-center gap-2 text-sm text-ink-2">{icons[tab]}{labels[tab]}</span>
      </div>
      {tab === 'admins' && (roles.data ? <AdminsTab roles={roles.data} /> : <CardSkeleton height={420} />)}
      {tab === 'roles' && (roles.data ? <RolesTab roles={roles.data} /> : <CardSkeleton height={520} />)}
      {tab === 'audit' && <AuditTab admins={admins.data?.items ?? []} />}
      {tab !== 'audit' && can('audit.view') && <p className="mt-4 text-xs text-ink-2">كل تغيير هنا يُسجَّل في <Link className="font-bold text-action" to="/admins?tab=audit">سجل التدقيق</Link>.</p>}
    </Page>
  );
}

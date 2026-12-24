import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Checkbox, FormControlLabel, IconButton, ListItemText, MenuItem, Switch, TextField, Tooltip } from '@mui/material';
import { Database, Pencil, Plus, Trash2, Lock, Info } from 'lucide-react';
import { services } from '@/services';
import type { MasterCollection, MasterData } from '@/services/contracts';
import type { City, Country, DiscoveryBanner, Governorate, ServiceType, ShipmentCategory, TransportMethodItem, VehicleType } from '@/types/domain';
import { useMasterData } from '@/hooks/useMasterData';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { Notice, Page, PageHeader } from '@/components/ui/Layout';
import { ConfirmDialog, FormDialog } from '@/components/ui/Overlays';
import { DataTable, type Column } from '@/components/data/DataTable';
import { PillTabs, SearchInput } from '@/components/data/Filters';
import { Badge, PendingDecisionBadge, ServiceBadge } from '@/components/ui/Badge';
import { IdText, Ltr } from '@/components/ui/Text';
import { ErrorState } from '@/components/feedback/States';
import { fmtNumber } from '@/utils/format';
import { t } from '@/i18n';

const bannerImages = import.meta.glob('../../assets/images/banner-*.webp', { eager: true, import: 'default' }) as Record<string, string>;
const bannerSrc = (name: string) => bannerImages[`../../assets/images/${name}.webp`];
const BANNER_KEYS = Object.keys(bannerImages).map((k) => k.replace(/^.*\/(banner-[^/]+)\.webp$/, '$1'));

const SERVICES: ServiceType[] = ['local_shipping', 'international_shipping', 'passenger_rides'];
const TABS: { value: MasterCollection; label: string }[] = [
  { value: 'countries', label: 'الدول' },
  { value: 'governorates', label: 'المحافظات' },
  { value: 'cities', label: 'المدن' },
  { value: 'transportMethods', label: 'وسائل النقل' },
  { value: 'vehicleTypes', label: 'أنواع المركبات' },
  { value: 'categories', label: 'فئات الشحنات' },
  { value: 'banners', label: 'بانرات الاكتشاف' },
];
const newId = (p: string) => `${p}-${Date.now().toString(36).slice(-5)}`;

type AnyItem = MasterData[MasterCollection][number];
type Editing = { collection: MasterCollection; item: AnyItem | null } | null;

/* ---------------- Edit dialog (one form per collection, local state) ---------------- */
function EditDialog({ editing, data, onClose }: { editing: Editing; data: MasterData; onClose: () => void }) {
  const collection = editing?.collection ?? 'countries';
  const isNew = !editing?.item;
  const initial = useMemo<Record<string, unknown>>(() => {
    if (editing?.item) return { ...editing.item } as Record<string, unknown>;
    switch (collection) {
      case 'countries': return { id: '', name: '', code: '', dialCode: '+', active: true, geo: { lat: 0, lng: 0 } } satisfies Country;
      case 'governorates': return { id: newId('gov'), name: '', countryId: 'EG', active: true } satisfies Governorate;
      case 'cities': return { id: newId('city'), name: '', countryId: 'EG', governorateId: data.governorates[0]?.id, active: true, geo: data.countries.find((c) => c.id === 'EG')?.geo ?? { lat: 30, lng: 31 } } satisfies City;
      case 'vehicleTypes': return { id: newId('veh'), name: '', maxSeats: 4, active: true } satisfies VehicleType;
      case 'categories': return { id: newId('cat'), name: '', restricted: false, restrictionNote: '', appliesTo: ['local_shipping', 'international_shipping'], active: true } satisfies ShipmentCategory;
      case 'banners': return { id: newId('BN'), audience: 'customer', service: 'local_shipping', label: '', title: '', body: '', cta: '', image: BANNER_KEYS[0] ?? 'banner-local-shipping', order: data.banners.length + 1, active: true } satisfies DiscoveryBanner;
      default: return {};
    }
  }, [editing, collection, data]);
  const [f, setF] = useState(initial);
  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const s = (k: string) => String(f[k] ?? '');

  const errors: Record<string, string> = {};
  if (s('name').trim().length < 2 && collection !== 'banners') errors.name = 'الاسم حرفان على الأقل';
  if (collection === 'countries') {
    if (!/^[A-Z]{2}$/.test(s('code'))) errors.code = 'رمز ISO من حرفين لاتينيين كبيرين';
    else if (isNew && data.countries.some((c) => c.id === s('code'))) errors.code = 'الدولة موجودة بالفعل';
    if (!/^\+\d{1,4}$/.test(s('dialCode'))) errors.dialCode = 'مثال: +20';
  }
  if (collection === 'vehicleTypes' && !(Number(f.maxSeats) >= 1 && Number(f.maxSeats) <= 14)) errors.maxSeats = 'من 1 إلى 14 مقعدًا';
  if (collection === 'categories' && !(f.appliesTo as ServiceType[]).length) errors.appliesTo = 'اختر خدمة واحدة على الأقل';
  if (collection === 'banners') {
    if (s('title').trim().length < 6) errors.title = 'العنوان 6 أحرف على الأقل';
    if (s('label').trim().length < 2) errors.label = 'مطلوب';
    if (s('cta').trim().length < 2) errors.cta = 'مطلوب';
  }
  const valid = Object.keys(errors).length === 0;

  const save = useAction(() => {
    const item = { ...f } as Record<string, unknown>;
    if (collection === 'countries') item.id = s('code');
    if (collection === 'vehicleTypes') item.maxSeats = Number(f.maxSeats);
    if (collection === 'banners') item.order = Number(f.order);
    if (collection === 'cities' && f.countryId !== 'EG') delete item.governorateId;
    return services.masterData.upsert(collection, item as unknown as AnyItem);
  }, { success: isNew ? 'تمت الإضافة' : 'تم حفظ التعديلات', onSuccess: onClose });

  const [touched, setTouched] = useState(false);
  const err = (k: string) => (touched && errors[k] ? { error: true, helperText: errors[k] } : {});
  const title = `${isNew ? 'إضافة' : 'تعديل'} — ${TABS.find((x) => x.value === collection)?.label}`;

  let fields: ReactNode = null;
  const nameField = <TextField label="الاسم" value={s('name')} onChange={(e) => set('name', e.target.value)} {...err('name')} autoFocus />;
  switch (collection) {
    case 'countries':
      fields = (<>{nameField}<div className="grid gap-4 sm:grid-cols-2">
        <TextField label="رمز الدولة (ISO)" value={s('code')} disabled={!isNew} onChange={(e) => set('code', e.target.value.toUpperCase().slice(0, 2))} slotProps={{ htmlInput: { dir: 'ltr' } }} {...err('code')} />
        <TextField label="مفتاح الاتصال" value={s('dialCode')} onChange={(e) => set('dialCode', e.target.value)} slotProps={{ htmlInput: { dir: 'ltr' } }} {...err('dialCode')} />
      </div></>);
      break;
    case 'governorates':
      fields = nameField;
      break;
    case 'cities':
      fields = (<>{nameField}<div className="grid gap-4 sm:grid-cols-2">
        <TextField select label="الدولة" value={s('countryId')} onChange={(e) => set('countryId', e.target.value)}>{data.countries.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
        <TextField select label="المحافظة" value={f.countryId === 'EG' ? s('governorateId') : ''} disabled={f.countryId !== 'EG'} onChange={(e) => set('governorateId', e.target.value)} helperText={f.countryId !== 'EG' ? 'للمدن المصرية فقط' : undefined}>{data.governorates.map((g) => <MenuItem key={g.id} value={g.id}>{g.name}</MenuItem>)}</TextField>
      </div></>);
      break;
    case 'transportMethods':
      fields = (<>{nameField}
        <TextField label="الوصف" multiline minRows={2} value={s('description')} onChange={(e) => set('description', e.target.value)} />
        <Notice tone="neutral" icon={<Lock className="size-5" />}>قواعد الوسيلة (تتطلب مركبة / تسمح بالركاب) ثابتة من متطلبات النظام: التوصيلات تتطلب سيارة مسجلة، والمواصلات العامة للشحن فقط.</Notice>
      </>);
      break;
    case 'vehicleTypes':
      fields = (<>{nameField}<TextField type="number" label="أقصى عدد مقاعد" value={s('maxSeats')} onChange={(e) => set('maxSeats', e.target.value)} {...err('maxSeats')} slotProps={{ htmlInput: { min: 1, max: 14 } }} /></>);
      break;
    case 'categories':
      fields = (<>{nameField}
        <TextField select label="تنطبق على" value={f.appliesTo as string[]} onChange={(e) => set('appliesTo', typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value)} {...err('appliesTo')}
          slotProps={{ select: { multiple: true, renderValue: (v) => (v as ServiceType[]).map((x) => t.services[x]).join('، ') } }}>
          {SERVICES.filter((x) => x !== 'passenger_rides').map((x) => <MenuItem key={x} value={x}><Checkbox size="small" checked={(f.appliesTo as string[]).includes(x)} /><ListItemText primary={t.services[x]} /></MenuItem>)}
        </TextField>
        <div className="rounded-xl border border-line p-3">
          <div className="flex items-center justify-between gap-2"><FormControlLabel control={<Switch checked={!!f.restricted} onChange={(e) => set('restricted', e.target.checked)} />} label="فئة مقيّدة (مقترح)" /><PendingDecisionBadge dec="DEC-13" /></div>
          {!!f.restricted && <TextField fullWidth size="small" className="!mt-2" label="ملاحظة القيد" value={s('restrictionNote')} onChange={(e) => set('restrictionNote', e.target.value)} />}
          <p className="mt-2 text-xs leading-5 text-ink-2">قائمة الفئات المقيّدة على مستوى المنصة قرار معلّق في SRS؛ العلامة هنا للعرض فقط ولا تمنع أي طلب.</p>
        </div>
      </>);
      break;
    case 'banners':
      fields = (<>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField select label="الجمهور" value={s('audience')} onChange={(e) => set('audience', e.target.value)}><MenuItem value="customer">العملاء</MenuItem><MenuItem value="captain">الكباتن</MenuItem></TextField>
          <TextField select label="الخدمة" value={s('service')} onChange={(e) => set('service', e.target.value)}>{SERVICES.map((x) => <MenuItem key={x} value={x}>{t.services[x]}</MenuItem>)}<MenuItem value="public_transport">نقل شحنات بالمواصلات العامة</MenuItem></TextField>
          <TextField label="الوسم" value={s('label')} onChange={(e) => set('label', e.target.value)} {...err('label')} />
          <TextField type="number" label="الترتيب" value={s('order')} onChange={(e) => set('order', e.target.value)} slotProps={{ htmlInput: { min: 1 } }} />
        </div>
        <TextField label="العنوان" value={s('title')} onChange={(e) => set('title', e.target.value)} {...err('title')} />
        <TextField label="النص" multiline minRows={2} value={s('body')} onChange={(e) => set('body', e.target.value)} />
        <TextField label="نص الزر" value={s('cta')} onChange={(e) => set('cta', e.target.value)} {...err('cta')} />
        <div>
          <p className="mb-2 text-xs font-bold text-ink-2s">الصورة (من الأصول المعتمدة)</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {BANNER_KEYS.map((k) => (
              <button key={k} type="button" aria-pressed={f.image === k} aria-label={k} onClick={() => set('image', k)} className={`overflow-hidden rounded-xl border-2 ${f.image === k ? 'border-action' : 'border-transparent'}`}>
                <img src={bannerSrc(k)} alt="" className="aspect-[4/3] w-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      </>);
      break;
  }

  return (
    <FormDialog error={save.error}
      open={!!editing}
      onClose={onClose}
      title={title}
      maxWidth={collection === 'banners' ? 'md' : 'sm'}
      onSubmit={() => { setTouched(true); if (valid) save.mutate(undefined); }}
      actions={<><Button onClick={onClose}>{t.common.cancel}</Button><Button type="submit" variant="contained" disabled={save.isPending || (touched && !valid)}>{t.common.save}</Button></>}
    >
      {fields}
      <FormControlLabel control={<Switch checked={!!f.active} onChange={(e) => set('active', e.target.checked)} />} label="مفعّل" />
    </FormDialog>
  );
}

/* ---------------- Page ---------------- */
export default function MasterDataPage() {
  const can = useCan();
  const canManage = can('masterdata.manage');
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.some((x) => x.value === sp.get('tab')) ? sp.get('tab') : 'countries') as MasterCollection;
  const setTab = (v: MasterCollection) => { const n = new URLSearchParams(); n.set('tab', v); setSp(n, { replace: true }); setPage(1); setQ(''); };
  const md = useMasterData();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [editing, setEditing] = useState<Editing>(null);
  const [del, setDel] = useState<{ collection: MasterCollection; id: string; name: string } | null>(null);
  const toggle = useAction((a: { collection: MasterCollection; id: string }) => services.masterData.toggle(a.collection, a.id), { success: 'تم تحديث الحالة' });
  const remove = useAction((a: { collection: MasterCollection; id: string }) => services.masterData.remove(a.collection, a.id), { success: 'تم الحذف', onSuccess: () => setDel(null) });

  const data = md.data;
  const govName = (id?: string) => data?.governorates.find((g) => g.id === id)?.name ?? '—';
  const countryName = (id?: string) => data?.countries.find((c) => c.id === id)?.name ?? id ?? '—';

  const rows = useMemo(() => {
    if (!data) return undefined;
    const list = data[tab] as AnyItem[];
    const needle = q.trim().toLowerCase();
    const filtered = needle ? list.filter((r) => JSON.stringify(r).toLowerCase().includes(needle)) : list;
    return tab === 'banners' ? [...(filtered as DiscoveryBanner[])].sort((a, b) => a.audience.localeCompare(b.audience) || a.order - b.order) : filtered;
  }, [data, tab, q]);
  const paged = rows?.slice((page - 1) * pageSize, page * pageSize);

  const activeCol: Column<AnyItem> = {
    key: 'active', header: 'الحالة', align: 'center',
    render: (r) => canManage
      ? <Switch size="small" checked={r.active} disabled={toggle.isPending} onChange={() => toggle.mutate({ collection: tab, id: r.id })} slotProps={{ input: { 'aria-label': `${r.active ? 'تعطيل' : 'تفعيل'} ${'name' in r ? r.name : r.id}` } }} />
      : <Badge tone={r.active ? 'success' : 'neutral'} dot>{r.active ? 'مفعّل' : 'معطّل'}</Badge>,
  };
  const actionsCol: Column<AnyItem> = {
    key: 'actions', header: <span className="sr-only">{t.common.actions}</span>, align: 'end', mobileHidden: false,
    render: (r) => canManage ? (
      <div className="flex justify-end gap-1">
        <Tooltip title={t.common.edit}><IconButton size="small" aria-label={`${t.common.edit} ${'name' in r ? r.name : r.id}`} onClick={() => setEditing({ collection: tab, item: r })}><Pencil className="size-4" /></IconButton></Tooltip>
        {tab !== 'transportMethods' && <Tooltip title={t.common.delete}><IconButton size="small" sx={{ color: 'error.main' }} aria-label={`${t.common.delete} ${'name' in r ? r.name : r.id}`} onClick={() => setDel({ collection: tab, id: r.id, name: 'name' in r ? r.name : (r as DiscoveryBanner).title })}><Trash2 className="size-4" /></IconButton></Tooltip>}
      </div>
    ) : null,
  };

  const specific: Record<MasterCollection, Column<AnyItem>[]> = {
    countries: [
      { key: 'name', header: 'الدولة', primary: true, render: (r) => <span className="font-bold text-ink">{(r as Country).name}</span> },
      { key: 'code', header: 'الرمز', render: (r) => <Ltr className="tabular font-bold">{(r as Country).code}</Ltr> },
      { key: 'dial', header: 'مفتاح الاتصال', render: (r) => <Ltr className="tabular">{(r as Country).dialCode}</Ltr> },
      { key: 'cities', header: 'المدن', align: 'center', render: (r) => <span className="tabular">{fmtNumber(data?.cities.filter((c) => c.countryId === r.id).length ?? 0)}</span> },
    ],
    governorates: [
      { key: 'name', header: 'المحافظة', primary: true, render: (r) => <span className="font-bold text-ink">{(r as Governorate).name}</span> },
      { key: 'id', header: 'المعرّف', render: (r) => <IdText id={r.id} /> },
      { key: 'cities', header: 'المدن', align: 'center', render: (r) => <span className="tabular">{fmtNumber(data?.cities.filter((c) => c.governorateId === r.id).length ?? 0)}</span> },
    ],
    cities: [
      { key: 'name', header: 'المدينة', primary: true, render: (r) => <span className="font-bold text-ink">{(r as City).name}</span> },
      { key: 'gov', header: 'المحافظة', render: (r) => <span className="text-sm">{govName((r as City).governorateId)}</span> },
      { key: 'country', header: 'الدولة', render: (r) => <span className="text-sm">{countryName((r as City).countryId)}</span> },
    ],
    transportMethods: [
      { key: 'name', header: 'الوسيلة', primary: true, render: (r) => <div><p className="font-bold text-ink">{(r as TransportMethodItem).name}</p><p className="text-xs text-ink-2">{(r as TransportMethodItem).description}</p></div> },
      { key: 'veh', header: 'تتطلب مركبة', align: 'center', render: (r) => <Badge tone={(r as TransportMethodItem).requiresVehicle ? 'info' : 'neutral'}>{(r as TransportMethodItem).requiresVehicle ? 'نعم' : 'لا'}</Badge> },
      { key: 'pax', header: 'تسمح بالركاب', align: 'center', render: (r) => <Badge tone={(r as TransportMethodItem).allowsPassengers ? 'info' : 'neutral'}>{(r as TransportMethodItem).allowsPassengers ? 'نعم' : 'شحن فقط'}</Badge> },
    ],
    vehicleTypes: [
      { key: 'name', header: 'النوع', primary: true, render: (r) => <span className="font-bold text-ink">{(r as VehicleType).name}</span> },
      { key: 'seats', header: 'أقصى مقاعد', align: 'center', render: (r) => <span className="tabular font-bold">{fmtNumber((r as VehicleType).maxSeats)}</span> },
    ],
    categories: [
      { key: 'name', header: 'الفئة', primary: true, render: (r) => <span className="font-bold text-ink">{(r as ShipmentCategory).name}</span> },
      { key: 'svc', header: 'تنطبق على', render: (r) => <div className="flex flex-wrap gap-1">{(r as ShipmentCategory).appliesTo.map((x) => <ServiceBadge key={x} service={x} short />)}</div> },
      { key: 'restricted', header: 'قيد (مقترح)', render: (r) => (r as ShipmentCategory).restricted ? <Badge tone="warning" title={(r as ShipmentCategory).restrictionNote}>مقيّدة</Badge> : <span className="text-ink-2">—</span> },
    ],
    banners: [
      { key: 'img', header: 'البانر', primary: true, render: (r) => { const b = r as DiscoveryBanner; return <div className="flex items-center gap-3"><img src={bannerSrc(b.image)} alt="" className="h-12 w-16 shrink-0 rounded-lg object-cover" /><div className="min-w-0"><p className="line-clamp-1 font-bold text-ink">{b.title}</p><p className="line-clamp-1 text-xs text-ink-2">{b.body}</p></div></div>; } },
      { key: 'aud', header: 'الجمهور', render: (r) => <Badge tone="outline">{(r as DiscoveryBanner).audience === 'customer' ? 'العملاء' : 'الكباتن'}</Badge> },
      { key: 'label', header: 'الوسم', hideBelow: 'lg', render: (r) => <span className="text-sm">{(r as DiscoveryBanner).label}</span> },
      { key: 'order', header: 'الترتيب', align: 'center', render: (r) => <span className="tabular">{(r as DiscoveryBanner).order}</span> },
    ],
  };
  const columns = [...specific[tab], activeCol, actionsCol];

  return (
    <Page>
      <PageHeader
        title={t.nav.masterData}
        icon={<Database className="size-5" />}
        description="القوائم المرجعية التي تعتمد عليها التطبيقات: الدول والمدن ووسائل النقل والمركبات وفئات الشحنات وبانرات الاكتشاف. التعطيل يخفي العنصر من الاختيارات الجديدة دون التأثير على السجلات القائمة."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.masterData }]}
        actions={canManage && tab !== 'transportMethods' && <Button variant="contained" startIcon={<Plus className="size-4" />} onClick={() => setEditing({ collection: tab, item: null })}>إضافة</Button>}
      />
      <div className="mb-4 overflow-x-auto"><PillTabs value={tab} onChange={setTab} ariaLabel="مجموعات البيانات" items={TABS.map((x) => ({ ...x, count: data ? (data[x.value] as AnyItem[]).length : undefined }))} /></div>
      {tab === 'transportMethods' && <div className="mb-4"><Notice tone="info" icon={<Info className="size-5" />}>وسائل النقل محددة في متطلبات النظام (سيارة خاصة، مواصلات عامة، طيران للشحن الدولي) ولا يمكن إضافتها أو حذفها؛ يمكن تعديل الاسم والوصف وتفعيل/تعطيل الوسيلة فقط.</Notice></div>}
      {md.error ? <ErrorState onRetry={() => md.refetch()} /> : (
        <div className="kh-card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
            <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="ابحث بالاسم أو المعرّف…" className="w-full sm:w-72" />
            {!canManage && <Badge tone="neutral" icon={<Lock className="size-3.5" />}>عرض فقط</Badge>}
          </div>
          <DataTable caption={TABS.find((x) => x.value === tab)!.label} columns={columns} rows={paged} rowKey={(r) => r.id} total={rows?.length} loading={md.isLoading} page={page} pageSize={pageSize} onPage={setPage} onPageSize={(s) => { setPageSize(s); setPage(1); }} />
        </div>
      )}
      {data && editing && <EditDialog key={`${editing.collection}-${editing.item?.id ?? 'new'}`} editing={editing} data={data} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!del}
        tone="error"
        title="حذف عنصر"
        body={`سيُحذف «${del?.name ?? ''}» نهائيًا من البيانات التجريبية. إذا كان مستخدمًا في سجلات قائمة سيتم رفض الحذف ويمكنك تعطيله بدلًا من ذلك.`}
        confirmLabel={t.common.delete}
        loading={remove.isPending} error={remove.error}
        onClose={() => setDel(null)}
        onConfirm={() => { if (del) remove.mutate({ collection: del.collection, id: del.id }); }}
      />
    </Page>
  );
}

import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, FormControlLabel, MenuItem, Radio, RadioGroup, Switch, TextField } from '@mui/material';
import {
  Settings as SettingsIcon, Globe2, Languages, BellRing, ShieldCheck, Crown, Package, XCircle, MapPin, Lock, Plug, FlaskConical, RotateCcw, Save, Info, AlertTriangle,
} from 'lucide-react';
import { services } from '@/services';
import { setSimulateErrors, simulateErrorsEnabled } from '@/services/mock';
import type { PlatformSettings } from '@/types/domain';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { toast } from '@/store/toastStore';
import { Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { ConfirmDialog } from '@/components/ui/Overlays';
import { Badge, PendingDecisionBadge, ProposedBadge } from '@/components/ui/Badge';
import { Ltr } from '@/components/ui/Text';
import { CardSkeleton, ErrorState } from '@/components/feedback/States';
import { t } from '@/i18n';

type Key = keyof PlatformSettings;
type Tab = Key | 'demo';
const TABS: { value: Tab; label: string; icon: ReactNode }[] = [
  { value: 'general', label: 'عام', icon: <Globe2 className="size-4" /> },
  { value: 'localization', label: 'اللغة والتنسيق', icon: <Languages className="size-4" /> },
  { value: 'notifications', label: 'تنبيهات الإدارة', icon: <BellRing className="size-4" /> },
  { value: 'verification', label: 'التحقق من الهوية', icon: <ShieldCheck className="size-4" /> },
  { value: 'subscriptions', label: 'اشتراكات الكباتن', icon: <Crown className="size-4" /> },
  { value: 'packages', label: 'باقات العملاء', icon: <Package className="size-4" /> },
  { value: 'cancellation', label: 'التأكيد والإلغاء', icon: <XCircle className="size-4" /> },
  { value: 'tracking', label: 'التتبع', icon: <MapPin className="size-4" /> },
  { value: 'security', label: 'الأمان', icon: <Lock className="size-4" /> },
  { value: 'integrations', label: 'التكاملات', icon: <Plug className="size-4" /> },
  { value: 'demo', label: 'وضع العرض التجريبي', icon: <FlaskConical className="size-4" /> },
];

/** A control that cannot be configured until the SRS decision is made. Rendered disabled, never silently resolved. */
function PendingRow({ dec, label, hint, control }: { dec: string; label: string; hint: string; control: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-canvas p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-ink-2s">{label}</p>
        <PendingDecisionBadge dec={dec} />
      </div>
      <p className="mt-1 text-xs leading-5 text-ink-2">{hint}</p>
      <div className="mt-3 opacity-70">{control}</div>
    </div>
  );
}
function Toggle({ label, hint, checked, onChange, disabled, badge }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; badge?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0"><p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">{label}{badge}</p>{hint && <p className="mt-0.5 text-xs leading-5 text-ink-2">{hint}</p>}</div>
      <Switch checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} slotProps={{ input: { 'aria-label': label } }} />
    </div>
  );
}

const IP_RE = /^(\d{1,3})(\.\d{1,3}){3}(\/\d{1,2})?$/;
function validate<K extends Key>(key: K, v: PlatformSettings[K]): Record<string, string> {
  const e: Record<string, string> = {};
  const x = v as Record<string, unknown>;
  if (key === 'general') {
    if (String(x.platformName).trim().length < 2) e.platformName = 'مطلوب';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x.supportEmail))) e.supportEmail = 'بريد غير صالح';
    if (!/^\+?[\d\s]{8,16}$/.test(String(x.supportPhone))) e.supportPhone = 'رقم غير صالح';
  }
  if (key === 'verification' && !(Number(x.reviewSlaHours) >= 1 && Number(x.reviewSlaHours) <= 168)) e.reviewSlaHours = 'من 1 إلى 168 ساعة';
  if (key === 'subscriptions') {
    if (!(Number(x.expiryReminderDays) >= 1 && Number(x.expiryReminderDays) <= 30)) e.expiryReminderDays = 'من 1 إلى 30 يومًا';
    if (!(Number(x.graceDays) >= 0 && Number(x.graceDays) <= 14)) e.graceDays = 'من 0 إلى 14 يومًا';
  }
  if (key === 'packages') {
    if (!(Number(x.nearExpiryDays) >= 1 && Number(x.nearExpiryDays) <= 30)) e.nearExpiryDays = 'من 1 إلى 30 يومًا';
    if (!(Number(x.nearExhaustionPercent) >= 50 && Number(x.nearExhaustionPercent) <= 99)) e.nearExhaustionPercent = 'من 50 إلى 99٪';
  }
  if (key === 'security') {
    const bad = String(x.ipAllowlist).split(/[\s,]+/).filter(Boolean).filter((ip) => !IP_RE.test(ip));
    if (bad.length) e.ipAllowlist = `عناوين غير صالحة: ${bad.join('، ')}`;
  }
  return e;
}

function SectionForm<K extends Key>({ k, initial, canEdit }: { k: K; initial: PlatformSettings[K]; canEdit: boolean }) {
  const [v, setV] = useState(initial);
  const x = v as Record<string, unknown>;
  const set = (field: string, value: unknown) => setV((p) => ({ ...p, [field]: value }));
  const num = (field: string) => (e: { target: { value: string } }) => set(field, e.target.value === '' ? '' : Number(e.target.value));
  const errors = validate(k, v);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const err = (f: string) => (errors[f] ? { error: true, helperText: errors[f] } : {});
  const save = useAction(() => services.settings.update(k, v), { success: 'تم حفظ الإعدادات (في التخزين المحلي للعرض التجريبي)' });
  const dis = !canEdit;
  const meta = TABS.find((tb) => tb.value === k)!;

  let body: ReactNode = null;
  switch (k) {
    case 'general':
      body = (<div className="grid gap-4 md:grid-cols-2">
        <TextField label="اسم المنصة" value={x.platformName} disabled={dis} onChange={(e) => set('platformName', e.target.value)} {...err('platformName')} />
        <TextField select label="المنطقة الزمنية" value={x.timezone} disabled><MenuItem value="Africa/Cairo">القاهرة (Africa/Cairo)</MenuItem></TextField>
        <TextField label="بريد الدعم" value={x.supportEmail} disabled={dis} onChange={(e) => set('supportEmail', e.target.value)} {...err('supportEmail')} slotProps={{ htmlInput: { dir: 'ltr' } }} />
        <TextField label="هاتف الدعم" value={x.supportPhone} disabled={dis} onChange={(e) => set('supportPhone', e.target.value)} {...err('supportPhone')} slotProps={{ htmlInput: { dir: 'ltr' } }} />
        <div className="md:col-span-2"><Toggle label="وضع الصيانة" badge={<ProposedBadge />} hint="علامة عرض فقط — في هذه النسخة لا توقف التطبيقات ولا تؤثر على أي مستخدم." checked={!!x.maintenanceMode} disabled={dis} onChange={(c) => set('maintenanceMode', c)} /></div>
      </div>);
      break;
    case 'localization':
      body = (<div className="grid gap-4 md:grid-cols-2">
        <TextField select label="اللغة الافتراضية" value={x.defaultLanguage} disabled helperText="الواجهة عربية أولًا (RTL)؛ القاموس مركزي في src/i18n"><MenuItem value="ar">العربية</MenuItem></TextField>
        <TextField select label="العملة" value={x.currency} disabled helperText="تُعرض الأسعار المتفق عليها فقط — لا مدفوعات نقل داخل التطبيق"><MenuItem value="EGP">جنيه مصري (EGP)</MenuItem></TextField>
        <TextField select label="تنسيق التاريخ" value={x.dateFormat} disabled={dis} onChange={(e) => set('dateFormat', e.target.value)}><MenuItem value="dd/MM/yyyy"><Ltr>dd/MM/yyyy</Ltr></MenuItem><MenuItem value="yyyy-MM-dd"><Ltr>yyyy-MM-dd</Ltr></MenuItem></TextField>
        <TextField select label="الأرقام" value={x.numerals} disabled={dis} onChange={(e) => set('numerals', e.target.value)} helperText="تُحفظ كتفضيل؛ اللوحة الحالية تعرض الأرقام اللاتينية لوضوح المعرّفات"><MenuItem value="latn">لاتينية (123)</MenuItem><MenuItem value="arab">عربية هندية (١٢٣)</MenuItem></TextField>
      </div>);
      break;
    case 'notifications':
      body = (<div className="divide-y divide-line">
        <Toggle label="ملخص يومي للمدراء" hint="ملخص بالبلاغات المفتوحة وطابور التحقق (محاكاة)." checked={!!x.adminDigest} disabled={dis} onChange={(c) => set('adminDigest', c)} />
        <Toggle label="تنبيه البلاغات الحرجة" hint="يظهر في مركز الإشعارات عند إنشاء بلاغ بأولوية حرجة." checked={!!x.criticalReportsAlert} disabled={dis} onChange={(c) => set('criticalReportsAlert', c)} />
        <Toggle label="تنبيه طابور التحقق" hint="عند تجاوز طلبات التحقق مهلة المراجعة." checked={!!x.verificationQueueAlert} disabled={dis} onChange={(c) => set('verificationQueueAlert', c)} />
        <Toggle label="ساعات الهدوء" hint="تأجيل التنبيهات غير الحرجة ليلًا." checked={!!x.quietHours} disabled={dis} onChange={(c) => set('quietHours', c)} />
      </div>);
      break;
    case 'verification':
      body = (<div className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField type="number" label="مهلة المراجعة (ساعات)" value={x.reviewSlaHours} disabled={dis} onChange={num('reviewSlaHours')} {...err('reviewSlaHours')} />
        </div>
        <div className="divide-y divide-line">
          <Toggle label="قبول جواز السفر بديلًا للبطاقة" checked={!!x.allowPassport} disabled={dis} onChange={(c) => set('allowPassport', c)} />
          <Toggle label="طلب صورة شخصية (سيلفي)" badge={<ProposedBadge />} checked={!!x.requireSelfie} disabled={dis} onChange={(c) => set('requireSelfie', c)} />
        </div>
        <PendingRow dec="DEC-12" label="مزود وسياسة التحقق من الهوية" hint="لم يُحسم في SRS هل التحقق يدوي أم عبر مزود خارجي، ولا شروط الرفض. المراجعة اليدوية في هذه اللوحة مقترح." control={<TextField select size="small" fullWidth disabled value="manual"><MenuItem value="manual">مراجعة يدوية (مقترح)</MenuItem></TextField>} />
      </div>);
      break;
    case 'subscriptions':
      body = (<div className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField type="number" label="التذكير قبل الانتهاء (أيام)" value={x.expiryReminderDays} disabled={dis} onChange={num('expiryReminderDays')} {...err('expiryReminderDays')} />
          <TextField type="number" label="فترة السماح بعد الانتهاء (أيام)" value={x.graceDays} disabled={dis} onChange={num('graceDays')} {...err('graceDays')} />
        </div>
        <Notice tone="info" icon={<Info className="size-5" />}>الإيراد الوحيد للمنصة هو اشتراكات الكباتن — لا عمولات على الرحلات أو الشحنات.</Notice>
        <PendingRow dec="DEC-02" label="توقيت التفعيل ومزود الدفع والتسعير" hint="لم يُحدد متى يُفعّل الاشتراك ولا وسيلة الدفع ولا الأسعار. التفعيل اليدوي من اللوحة مقترح، والأسعار المعروضة توضيحية." control={<TextField select size="small" fullWidth disabled value="none" label="مزود الدفع"><MenuItem value="none">غير محدد</MenuItem></TextField>} />
      </div>);
      break;
    case 'packages':
      body = (<div className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField type="number" label="تنبيه قرب الانتهاء (أيام)" value={x.nearExpiryDays} disabled={dis} onChange={num('nearExpiryDays')} {...err('nearExpiryDays')} />
          <TextField type="number" label="تنبيه قرب الاستنفاد (٪)" value={x.nearExhaustionPercent} disabled={dis} onChange={num('nearExhaustionPercent')} {...err('nearExhaustionPercent')} />
        </div>
        <Notice tone="neutral" icon={<Info className="size-5" />}>تُفعَّل الباقات من الإدارة فقط ولا يشتريها العميل داخل التطبيق، ولا تغطي تكلفة النقل المتفق عليها مع الكابتن.</Notice>
        <PendingRow dec="DEC-01" label="الاستخدام بدون باقة" hint="لم يُحسم هل يُسمح بعدد مجاني من الطلبات أو استخدام مفتوح أو منع الطلب. لا يوجد أي تقييد مطبّق." control={<RadioGroup row value=""><FormControlLabel disabled value="free" control={<Radio size="small" />} label="حد مجاني" /><FormControlLabel disabled value="open" control={<Radio size="small" />} label="مفتوح" /><FormControlLabel disabled value="blocked" control={<Radio size="small" />} label="ممنوع" /></RadioGroup>} />
      </div>);
      break;
    case 'cancellation':
      body = (<div className="flex flex-col gap-4">
        <Toggle label="السماح بملاحظات إدارية على الإلغاء" hint="توثيق فقط عبر البلاغات — لا تلغي الإدارة حجوزات نيابة عن الأطراف." checked={!!x.allowAdminNotes} disabled={dis} onChange={(c) => set('allowAdminNotes', c)} />
        <PendingRow dec="DEC-04" label="جهة التأكيد النهائي ومهلته" hint="الاتفاق على السعر والتأكيد النهائي خطوتان منفصلتان؛ من يؤكد ومتى تنتهي المهلة قرار معلّق." control={<TextField size="small" disabled label="مهلة التأكيد" value="—" />} />
        <PendingRow dec="DEC-05" label="انتهاء صلاحية العروض" hint="لا تنتهي العروض تلقائيًا في هذه النسخة." control={<TextField size="small" disabled label="مدة صلاحية العرض" value="—" />} />
        <PendingRow dec="DEC-09" label="صلاحية الإلغاء والتعويض" hint="لم يُحدد من يلغي وبأي شروط ولا أي تعويض." control={<TextField size="small" disabled label="سياسة الإلغاء" value="—" />} />
      </div>);
      break;
    case 'tracking':
      body = (<div className="flex flex-col gap-4">
        <Toggle label="إظهار دقة آخر موقع مُبلَّغ" checked={!!x.showAccuracy} disabled={dis} onChange={(c) => set('showAccuracy', c)} />
        <Notice tone="info" icon={<MapPin className="size-5" />}>التتبع مجاني ومرتبط بشحنة محددة، يتوقف بعد التسليم، ولا يوجد تتبع مستمر للكابتن ولا تتبع للركاب. لا يوجد تكامل GPS حقيقي في هذه النسخة.</Notice>
        <PendingRow dec="DEC-10" label="مدة الاحتفاظ بالمواقع وحد «قديم»" hint="مدة حفظ النقاط ومتى يُعتبر آخر موقع قديمًا لم تُحدد." control={<TextField size="small" disabled label="الاحتفاظ (أيام)" value="—" />} />
      </div>);
      break;
    case 'security':
      body = (<div className="flex flex-col gap-4">
        <Notice tone="warning" icon={<AlertTriangle className="size-5" />}>المصادقة في هذه النسخة تجريبية (مقارنة بصمة محلية) وليست أمانًا إنتاجيًا. يجب تطبيق هذه السياسات في الخادم.</Notice>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField select label="انتهاء الجلسة بعد عدم النشاط" value={x.sessionTimeoutMinutes} disabled={dis} onChange={(e) => set('sessionTimeoutMinutes', Number(e.target.value))}>
            {[15, 30, 60, 120, 480].map((m) => <MenuItem key={m} value={m}>{m < 60 ? `${m} دقيقة` : `${m / 60} ساعة`}</MenuItem>)}
          </TextField>
        </div>
        <Toggle label="إلزام كل المدراء بالتحقق بخطوتين" badge={<ProposedBadge />} checked={!!x.enforce2fa} disabled={dis} onChange={(c) => set('enforce2fa', c)} />
        <TextField label="قائمة عناوين IP المسموحة" placeholder="41.33.0.0/16, 196.219.10.4" multiline minRows={2} value={x.ipAllowlist} disabled={dis} onChange={(e) => set('ipAllowlist', e.target.value)} {...(errors.ipAllowlist ? err('ipAllowlist') : { helperText: 'اتركها فارغة للسماح بأي عنوان. افصل بفاصلة.' })} slotProps={{ htmlInput: { dir: 'ltr' } }} />
      </div>);
      break;
    case 'integrations': {
      const names: Record<keyof PlatformSettings['integrations'], [string, string]> = {
        maps: ['الخرائط والمواقع', 'الخريطة الحالية توضيحية — لا GPS حقيقي'],
        sms: ['رسائل SMS و OTP', 'لا تُرسل أكواد تحقق أو تسليم حقيقية'],
        push: ['الإشعارات الفورية', 'الإشعارات محاكاة داخل اللوحة'],
        payments: ['المدفوعات', 'لا مدفوعات نقل داخل التطبيق؛ مزود الاشتراكات معلّق (DEC-02)'],
        identity: ['التحقق من الهوية', 'مزود التحقق معلّق (DEC-12)'],
      };
      body = (<ul className="divide-y divide-line">
        {(Object.keys(names) as (keyof typeof names)[]).map((n) => (
          <li key={n} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div><p className="text-sm font-bold text-ink">{names[n][0]}</p><p className="text-xs text-ink-2">{names[n][1]}</p></div>
            <div className="flex items-center gap-2"><Badge tone="neutral" dot>غير متصل</Badge><Button size="small" variant="outlined" disabled>ربط — يتطلب الخادم</Button></div>
          </li>
        ))}
      </ul>);
      break;
    }
  }

  const readOnlySection = k === 'integrations';
  return (
    <Section
      title={<span className="flex items-center gap-2">{meta.icon}{meta.label}</span>}
      actions={!readOnlySection && canEdit ? <>
        {dirty && <Badge tone="warning">تغييرات غير محفوظة</Badge>}
        <Button size="small" startIcon={<RotateCcw className="size-4" />} disabled={!dirty || save.isPending} onClick={() => setV(initial)}>تراجع</Button>
        <Button size="small" variant="contained" startIcon={<Save className="size-4" />} disabled={!dirty || Object.keys(errors).length > 0 || save.isPending} onClick={() => save.mutate(undefined)}>{t.common.save}</Button>
      </> : !canEdit && !readOnlySection ? <Badge tone="neutral" icon={<Lock className="size-3" />}>عرض فقط</Badge> : undefined}
    >
      {body}
    </Section>
  );
}

function DemoSection() {
  const qc = useQueryClient();
  const [sim, setSim] = useState(simulateErrorsEnabled());
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Section title={<span className="flex items-center gap-2"><FlaskConical className="size-4" />وضع العرض التجريبي</span>}>
      <div className="flex flex-col gap-4">
        <Notice tone="warning" icon={<AlertTriangle className="size-5" />} title="بيانات تجريبية بالكامل">كل الأسماء والأرقام والمستندات وهمية. التعديلات تُحفظ في التخزين المحلي للمتصفح فقط. لا يوجد خادم أو قاعدة بيانات أو GPS أو دفع أو OTP أو إشعارات حقيقية.</Notice>
        <div className="rounded-xl border border-line p-4">
          <p className="text-sm font-bold text-ink">بيانات الدخول التجريبية</p>
          <p className="mt-1 text-sm text-ink-2s"><Ltr>admin@khodnymaak.com</Ltr> · <Ltr>Demo@12345</Ltr></p>
          <p className="mt-1 text-xs text-ink-2">لا تُخزَّن كلمة المرور؛ تُقارن بصمتها (SHA-256) محليًا. هذه ليست مصادقة إنتاجية.</p>
        </div>
        <div className="divide-y divide-line">
          <Toggle label="محاكاة أخطاء الشبكة" hint="يفشل نحو 35٪ من الطلبات لعرض حالات الخطأ وإعادة المحاولة." checked={sim} onChange={(c) => { setSimulateErrors(c); setSim(c); toast.info(c ? 'تم تفعيل محاكاة الأخطاء' : 'تم إيقاف محاكاة الأخطاء'); }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warning-bg p-4">
          <div><p className="text-sm font-bold text-warning-text">إعادة ضبط البيانات التجريبية</p><p className="text-xs text-ink-2s">يحذف كل التعديلات ويعيد البيانات الأصلية. جلستك الحالية تبقى.</p></div>
          <Button variant="contained" color="warning" startIcon={<RotateCcw className="size-4" />} onClick={() => setResetOpen(true)}>{t.common.reset}</Button>
        </div>
      </div>
      <ConfirmDialog open={resetOpen} tone="warning" title={t.topbar.resetDemo} body={t.topbar.resetDemoConfirm} confirmLabel={t.common.reset} loading={busy} onClose={() => setResetOpen(false)}
        onConfirm={async () => { setBusy(true); await services.demo.reset(); await qc.invalidateQueries(); setBusy(false); setResetOpen(false); toast.success(t.topbar.resetDone); }} />
    </Section>
  );
}

export default function SettingsPage() {
  const can = useCan();
  const canEdit = can('settings.manage');
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.some((x) => x.value === sp.get('tab')) ? sp.get('tab') : 'general') as Tab;
  const setTab = (v: Tab) => setSp(new URLSearchParams({ tab: v }), { replace: true });
  const q = useQuery({ queryKey: ['settings'], queryFn: () => services.settings.get() });

  return (
    <Page>
      <PageHeader
        title={t.nav.settings}
        icon={<SettingsIcon className="size-5" />}
        description="إعدادات تشغيلية للوحة والمنصة. الخيارات المرتبطة بقرارات معلّقة في SRS معروضة لكنها معطّلة ولا تُحسم من الواجهة."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.settings }]}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[240px_1fr]">
        <nav aria-label="أقسام الإعدادات" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {TABS.map((x) => (
              <li key={x.value} className="shrink-0">
                <button type="button" onClick={() => setTab(x.value)} aria-current={tab === x.value ? 'page' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-start text-sm transition-colors ${tab === x.value ? 'bg-highlight font-bold text-action' : 'text-ink-2s hover:bg-card hover:text-ink'}`}>
                  {x.icon}{x.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          {tab === 'demo' ? <DemoSection /> : q.error ? <ErrorState onRetry={() => q.refetch()} /> : !q.data ? <CardSkeleton height={360} /> : (
            <SectionForm key={`${tab}-${JSON.stringify(q.data[tab])}`} k={tab} initial={q.data[tab]} canEdit={canEdit} />
          )}
        </div>
      </div>
    </Page>
  );
}

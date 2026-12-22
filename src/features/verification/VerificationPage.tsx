import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Checkbox, FormControlLabel, TextField } from '@mui/material';
import { ShieldCheck, PlayCircle, FileWarning, CheckCircle2, ExternalLink, StickyNote, ImageOff } from 'lucide-react';
import { services } from '@/services';
import type { CaptainRow } from '@/services/contracts';
import { useListQuery } from '@/hooks/useListQuery';
import { usePaged } from '@/hooks/usePaged';
import { useAction } from '@/hooks/useAction';
import { useCan } from '@/store/authStore';
import { KeyValue, Notice, Page, PageHeader, Section } from '@/components/ui/Layout';
import { FormDialog, ConfirmDialog } from '@/components/ui/Overlays';
import { FilterBar, FilterSelect, PillTabs, optionsFrom } from '@/components/data/Filters';
import { DataTable, type Column } from '@/components/data/DataTable';
import { PendingDecisionBadge, ServiceBadge, StatusBadge } from '@/components/ui/Badge';
import { Ltr, PersonCell } from '@/components/ui/Text';
import { Timeline } from '@/components/domain/Blocks';
import { EmptyState } from '@/components/feedback/States';
import { fmtDateTime, fmtRelative } from '@/utils/format';
import { t } from '@/i18n';

const MISSING = ['صورة واضحة للوجه الأمامي للمستند', 'صورة الوجه الخلفي للمستند', 'صورة شخصية مطابقة', 'بيانات المركبة (للتوصيلات)', 'تاريخ صلاحية المستند غير مقروء'];

/** Synthetic, clearly-labelled sample document (never a real ID). */
function SyntheticDoc({ c }: { c: CaptainRow }) {
  const passport = c.verification.documentType === 'passport';
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-[linear-gradient(135deg,var(--kh-highlight),var(--kh-card))] p-4">
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <span className="-rotate-12 select-none text-4xl font-extrabold tracking-widest text-error/15"><bdi dir="ltr">SAMPLE · DEMO</bdi></span>
      </div>
      <div className="relative flex items-start gap-4">
        <div className="grid h-24 w-20 shrink-0 place-items-center rounded-lg bg-neutral-bg text-ink-2"><ImageOff className="size-6" aria-hidden /></div>
        <div className="min-w-0 flex-1 text-xs">
          <p className="font-bold text-ink">{passport ? 'جواز سفر — نموذج تجريبي' : 'بطاقة رقم قومي — نموذج تجريبي'}</p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
            <dt className="text-ink-2">الاسم</dt><dd className="font-bold text-ink">{c.name}</dd>
            <dt className="text-ink-2">رقم المستند</dt><dd><Ltr className="font-bold">{c.verification.documentRef}</Ltr></dd>
            <dt className="text-ink-2">تاريخ الرفع</dt><dd>{fmtDateTime(c.verification.submittedAt)}</dd>
          </dl>
        </div>
      </div>
      <p className="relative mt-3 text-[11px] text-ink-2">مستند اصطناعي لأغراض العرض. الرقم مُقنّع ولا يُعرض أي مستند حقيقي.</p>
    </div>
  );
}

function ReviewPanel({ id }: { id: string }) {
  const can = useCan();
  const list = usePaged('verification-one', { search: id, pageSize: 5 }, services.verification.queue);
  const c = list.data?.items.find((x) => x.id === id);
  const [note, setNote] = useState('');
  const [completion, setCompletion] = useState(false);
  const [approve, setApprove] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  useEffect(() => { setChecks({}); setNote(''); }, [id]);

  const decide = useAction((a: { decision: 'start_review' | 'approve' | 'request_completion'; note: string; missing?: string[] }) => services.verification.decide(id, a.decision, a.note, a.missing), {
    success: (_, a) => (a.decision === 'approve' ? 'تم اعتماد الهوية — الكابتن موثّق الآن' : a.decision === 'request_completion' ? 'تم إرسال طلب الاستكمال للكابتن' : 'بدأت المراجعة'),
    onSuccess: () => { setCompletion(false); setApprove(false); setMissing([]); setNote(''); },
  });
  const addNote = useAction((n: string) => services.verification.addNote(id, n), { success: 'تمت إضافة الملاحظة', onSuccess: () => setNote('') });

  if (!c) return <Section><EmptyState compact title={list.isLoading ? t.common.loading : 'لم يتم العثور على الكابتن'} hint="" /></Section>;
  const st = c.verification.status;
  const reviewer = can('verification.review');
  const checklist = ['الاسم في المستند مطابق لاسم الحساب', 'المستند ساري وغير منتهي', 'الصورة الشخصية مطابقة', 'لا توجد علامات تلاعب ظاهرة'];
  const allChecked = checklist.every((k) => checks[k]);

  return (
    <div className="flex flex-col gap-5">
      <Section
        title={<span className="flex items-center gap-2">{c.name}<StatusBadge kind="verificationStatus" value={st} /></span>}
        subtitle={<>تم الرفع {fmtRelative(c.verification.submittedAt)} · <Ltr>{c.id}</Ltr></>}
        actions={<Button size="small" variant="text" endIcon={<ExternalLink className="size-3.5" />} component={Link} to={`/captains/${c.id}`}>ملف الكابتن</Button>}
      >
        <div className="grid gap-5 lg:grid-cols-2">
          <SyntheticDoc c={c} />
          <div className="flex flex-col gap-4">
            <KeyValue items={[
              { label: 'نوع المستند', value: t.documentType[c.verification.documentType] },
              { label: 'المدينة', value: c.cityName },
              { label: 'الخدمات المطلوبة', value: <div className="flex flex-wrap gap-1">{c.services.map((s) => <ServiceBadge key={s} service={s} short />)}</div>, full: true },
              { label: 'المركبة', value: c.vehicle ? `${c.vehicle.model} · ${c.vehicle.plate}` : 'لا توجد', full: true },
            ]} />
            {c.verification.missingItems?.length ? (
              <Notice tone="warning" icon={<FileWarning className="size-5" />} title="بيانات مطلوب استكمالها">
                <ul className="list-disc ps-4">{c.verification.missingItems.map((m) => <li key={m}>{m}</li>)}</ul>
              </Notice>
            ) : null}
          </div>
        </div>
      </Section>

      {st !== 'verified' && (
        <Section title="قائمة المراجعة" subtitle="إرشادية للمراجِع — سياسة التحقق ومزوّد الخدمة قرار معلّق" actions={<PendingDecisionBadge dec="DEC-12" />}>
          <div className="grid gap-1 sm:grid-cols-2">
            {checklist.map((k) => (
              <FormControlLabel key={k} disabled={!reviewer || st !== 'under_review'} control={<Checkbox size="small" checked={!!checks[k]} onChange={(e) => setChecks((s) => ({ ...s, [k]: e.target.checked }))} />} label={<span className="text-sm">{k}</span>} />
            ))}
          </div>
          {st !== 'under_review' && <p className="mt-2 text-xs text-ink-2">ابدأ المراجعة أولًا لتفعيل قائمة التحقق.</p>}
          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            {!reviewer && <p className="text-sm text-ink-2">{t.common.restrictedHint}</p>}
            {reviewer && st !== 'under_review' && (
              <Button variant="contained" startIcon={<PlayCircle className="size-4" />} disabled={decide.isPending} onClick={() => decide.mutate({ decision: 'start_review', note: '' })}>بدء المراجعة</Button>
            )}
            {reviewer && st === 'under_review' && (
              <>
                <Button variant="contained" color="success" startIcon={<CheckCircle2 className="size-4" />} disabled={!allChecked || decide.isPending} onClick={() => setApprove(true)}>اعتماد الهوية</Button>
                <Button variant="outlined" color="warning" startIcon={<FileWarning className="size-4" />} onClick={() => setCompletion(true)}>طلب استكمال</Button>
              </>
            )}
          </div>
          {reviewer && st === 'under_review' && !allChecked && <p className="mt-2 text-xs text-ink-2">أكمل بنود المراجعة لتفعيل الاعتماد.</p>}
        </Section>
      )}

      <Section title="الملاحظات والسجل">
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            {c.verification.notes.length ? (
              <ul className="mb-3 flex flex-col gap-2">{c.verification.notes.map((n, i) => <li key={i} className="rounded-lg bg-neutral-bg px-3 py-2 text-sm text-ink-2s">{n}</li>)}</ul>
            ) : <p className="mb-3 text-sm text-ink-2">لا توجد ملاحظات.</p>}
            {can('verification.view') && (
              <div className="flex gap-2">
                <TextField size="small" fullWidth placeholder="أضف ملاحظة داخلية…" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button variant="outlined" startIcon={<StickyNote className="size-4" />} disabled={note.trim().length < 3 || addNote.isPending} onClick={() => addNote.mutate(note.trim())}>إضافة</Button>
              </div>
            )}
          </div>
          <Timeline events={[...c.verification.history].reverse().map((h) => ({ id: h.id, at: h.at, label: t.verificationStatus[h.status], actor: h.actor, note: h.note, tone: h.status === 'verified' ? 'success' : h.status === 'needs_completion' ? 'warning' : 'info' }))} />
        </div>
      </Section>

      <ConfirmDialog
        open={approve}
        title={`اعتماد هوية ${c.name}`}
        body="سيصبح الكابتن موثّقًا. نشر الرحلات يتطلب أيضًا اشتراكًا فعّالًا (سياسة تفعيل الاشتراك قرار معلّق DEC-02)."
        confirmLabel="اعتماد"
        loading={decide.isPending} error={decide.error}
        onClose={() => setApprove(false)}
        onConfirm={() => decide.mutate({ decision: 'approve', note: 'تمت مطابقة المستند وفق قائمة المراجعة' })}
      />
      <FormDialog error={decide.error}
        open={completion}
        onClose={() => setCompletion(false)}
        title="طلب استكمال بيانات التحقق"
        subtitle="سيظهر للكابتن ما يجب استكماله. لا توجد حالة «رفض» في متطلبات التحقق."
        onSubmit={() => decide.mutate({ decision: 'request_completion', note: note.trim() || missing.join('، '), missing })}
        actions={<><Button onClick={() => setCompletion(false)}>{t.common.cancel}</Button><Button type="submit" variant="contained" color="warning" disabled={!missing.length || decide.isPending}>إرسال الطلب</Button></>}
      >
        <div className="flex flex-col">
          {MISSING.map((m) => (
            <FormControlLabel key={m} control={<Checkbox size="small" checked={missing.includes(m)} onChange={(e) => setMissing((s) => (e.target.checked ? [...s, m] : s.filter((x) => x !== m)))} />} label={<span className="text-sm">{m}</span>} />
          ))}
        </div>
        <TextField label="ملاحظة للكابتن (اختياري)" multiline minRows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </FormDialog>
    </div>
  );
}

/** Compact two-column queue so it fits the split view next to the review panel. */
const columns: Column<CaptainRow>[] = [
  { key: 'name', header: 'الكابتن', sortKey: 'name', primary: true, render: (r) => <PersonCell name={r.name} sub={<><Ltr>{r.id}</Ltr> · {fmtRelative(r.verification.submittedAt)}</>} /> },
  { key: 'status', header: 'الحالة', sortKey: 'submittedAt', align: 'end', render: (r) => <StatusBadge kind="verificationStatus" value={r.verification.status} /> },
];

export default function VerificationPage() {
  const [sp, setSp] = useSearchParams();
  const q = useListQuery(['verification', 'document'], { defaults: { verification: 'pending' } });
  const list = usePaged('verification', q.params, services.verification.queue);
  const counts = usePaged('verification-counts', { pageSize: 100000 }, services.verification.queue);
  const selected = sp.get('captain') ?? undefined;
  const by = (s: string) => counts.data?.items.filter((c) => c.verification.status === s).length;
  const select = (id: string) => { const n = new URLSearchParams(sp); n.set('captain', id); setSp(n, { replace: true }); };

  useEffect(() => {
    if (!selected && list.data?.items[0] && window.matchMedia('(min-width: 1360px)').matches) select(list.data.items[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, selected]);

  return (
    <Page>
      <PageHeader
        title={t.nav.verification}
        icon={<ShieldCheck className="size-5" />}
        description="مراجعة هويات الكباتن: حساب جديد ← قيد المراجعة ← يحتاج استكمال ← موثّق. لا يُعرض أي مستند حقيقي."
        crumbs={[{ label: t.nav.overview, to: '/' }, { label: t.nav.verification }]}
        badges={<PendingDecisionBadge dec="DEC-12" />}
      />
      <div className="mb-4">
        <PillTabs
          ariaLabel="حالة التحقق"
          value={(q.filters.verification ?? 'pending') as string}
          onChange={(v) => q.setFilter('verification', v)}
          items={[
            { value: 'pending', label: 'كل المعلّق', count: counts.data ? counts.data.items.filter((c) => c.verification.status !== 'verified').length : undefined },
            { value: 'new_pending', label: t.verificationStatus.new_pending, count: by('new_pending') },
            { value: 'under_review', label: t.verificationStatus.under_review, count: by('under_review') },
            { value: 'needs_completion', label: t.verificationStatus.needs_completion, count: by('needs_completion') },
            { value: 'verified', label: t.verificationStatus.verified, count: by('verified') },
          ]}
        />
      </div>
      <div className="grid items-start gap-5 min-[1360px]:grid-cols-[430px_1fr]">
        <div className="kh-card overflow-hidden">
          <FilterBar q={q} searchPlaceholder="الاسم أو المعرّف أو رقم المستند…">
            <FilterSelect label="المستند" value={q.filters.document} onChange={(v) => q.setFilter('document', v)} options={optionsFrom(t.documentType)} minWidth={140} />
          </FilterBar>
          <DataTable
            caption="قائمة انتظار التحقق"
            columns={columns}
            rows={list.data?.items}
            rowKey={(r) => r.id}
            total={list.data?.total}
            loading={list.isFetching}
            error={list.error}
            onRetry={() => list.refetch()}
            page={q.page}
            pageSize={q.pageSize}
            onPage={q.setPage}
            sort={q.sort}
            onSort={q.setSort}
            onRowClick={(r) => { select(r.id); if (!window.matchMedia('(min-width: 1360px)').matches) setTimeout(() => document.getElementById('review-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }}
            rowTone={(r) => (r.id === selected ? 'bg-highlight' : undefined)}
            dense
            empty={<EmptyState icon={ShieldCheck} title="لا توجد طلبات في هذه الحالة" hint="" />}
          />
        </div>
        <div id="review-panel" className="min-w-0 scroll-mt-24">{selected ? <ReviewPanel id={selected} /> : <div className="kh-card"><EmptyState icon={ShieldCheck} title="اختر كابتن للمراجعة" hint="اختر طلبًا من القائمة لعرض المستند التجريبي وقائمة المراجعة." /></div>}</div>
      </div>
    </Page>
  );
}

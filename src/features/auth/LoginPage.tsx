import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'motion/react';
import { Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, useMediaQuery, InputAdornment, TextField, Tooltip } from '@mui/material';
import { Eye, EyeOff, Mail, Lock, ShieldAlert, ArrowLeft, Moon, Sun, CheckCircle2, AlertCircle, Sparkles } from 'lucide-react';
import { services } from '@/services';
import { useAuthStore } from '@/store/authStore';
import { useUiStore } from '@/store/uiStore';
import { ServiceError } from '@/services/contracts';
import { LoginVisual } from './LoginVisual';
import { t } from '@/i18n';

const DEMO = { email: 'admin@khodnymaak.com', password: 'Demo@12345' };

const schema = z.object({
  email: z.string().trim().min(1, t.common.required).email(t.auth.emailInvalid),
  password: z.string().min(1, t.common.required).min(8, t.auth.passwordShort),
  remember: z.boolean(),
});
type Form = z.infer<typeof schema>;

function ForgotDialog({ open, onClose, initialEmail }: { open: boolean; onClose: () => void; initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const valid = z.string().email().safeParse(email.trim()).success;
  const [touched, setTouched] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth slotProps={{ transition: { onEnter: () => { setEmail(initialEmail); setState('idle'); setTouched(false); } } }}>
      <DialogTitle>{t.auth.forgotTitle}</DialogTitle>
      <DialogContent>
        {state === 'sent' ? (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-success-bg text-success"><CheckCircle2 className="size-6" /></span>
            <p className="text-sm leading-6 text-ink-2s">{t.auth.forgotSent}</p>
          </div>
        ) : (
          <>
            <p className="mb-4 text-sm text-ink-2s">{t.auth.forgotBody}</p>
            <TextField
              autoFocus
              fullWidth
              label={t.auth.email}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched(true)}
              error={touched && !valid}
              helperText={touched && !valid ? t.auth.emailInvalid : ' '}
              slotProps={{ htmlInput: { dir: 'ltr', inputMode: 'email', autoComplete: 'email' } }}
            />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{state === 'sent' ? t.common.close : t.common.cancel}</Button>
        {state !== 'sent' && (
          <Button
            variant="contained"
            disabled={state === 'sending'}
            onClick={async () => {
              setTouched(true);
              if (!valid) return;
              setState('sending');
              await services.auth.requestPasswordReset(email.trim());
              setState('sent');
            }}
          >
            {state === 'sending' ? t.common.loading : t.auth.forgotSend}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export default function LoginPage() {
  const session = useAuthStore((s) => s.session);
  const signIn = useAuthStore((s) => s.signIn);
  const mode = useUiStore((s) => s.mode);
  const toggleMode = useUiStore((s) => s.toggleMode);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const desktop = useMediaQuery('(min-width: 1024px)');
  const { register, handleSubmit, setValue, watch, formState: { errors, isSubmitting } } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '', remember: true },
  });

  if (session) return <Navigate to={sp.get('next') || '/'} replace />;

  const onSubmit = async (v: Form) => {
    setError(null);
    try {
      const { session: s, admin } = await services.auth.login(v.email, v.password, v.remember);
      signIn(s, admin);
      setValue('password', '');
      const next = sp.get('next');
      nav(next && next.startsWith('/') && !next.startsWith('//') ? next : '/', { replace: true });
    } catch (e) {
      setError(e instanceof ServiceError && e.code === 'validation' ? t.auth.invalid : 'تعذّر الاتصال بخدمة الدخول التجريبية. حاول مرة أخرى.');
      setValue('password', '');
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas lg:flex-row">
      {/* Form side (start / right in RTL) */}
      <main className="relative flex flex-1 flex-col px-5 py-6 sm:px-10 lg:max-w-[600px] lg:px-14 xl:max-w-[640px]">
        <div className="flex items-center justify-between">
          <span />
          <Tooltip title={t.topbar.theme}>
            <IconButton onClick={toggleMode} aria-label={t.topbar.theme}>{mode === 'light' ? <Moon className="size-5" /> : <Sun className="size-5" />}</IconButton>
          </Tooltip>
        </div>

        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-8">
          <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.2, 0, 0, 1] }}>
            <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-highlight px-3 py-1 text-xs font-bold text-action">
              <Sparkles className="size-3.5" aria-hidden />{t.app.console}
            </p>
            <h1 className="text-[28px] font-extrabold leading-tight text-ink">{t.auth.title}</h1>
            <p className="mt-2 text-sm leading-6 text-ink-2">{t.auth.subtitle}</p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.08, ease: [0.2, 0, 0, 1] }}
            className="mt-6 rounded-2xl border border-warning/35 bg-warning-bg p-4"
          >
            <div className="flex gap-3">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning-text" aria-hidden />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-bold text-ink">{t.auth.demoTitle}</p>
                <p className="mt-1 leading-6 text-ink-2s">{t.auth.demoBody}</p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  <dt className="text-ink-2">{t.auth.email}</dt><dd><bdi dir="ltr" className="font-bold text-ink">{DEMO.email}</bdi></dd>
                  <dt className="text-ink-2">{t.auth.password}</dt><dd><bdi dir="ltr" className="font-bold text-ink">{DEMO.password}</bdi></dd>
                </dl>
                <button
                  type="button"
                  onClick={() => { setValue('email', DEMO.email, { shouldValidate: true }); setValue('password', DEMO.password, { shouldValidate: true }); setError(null); }}
                  className="mt-2.5 text-xs font-bold text-action hover:underline"
                >
                  {t.auth.useDemo}
                </button>
              </div>
            </div>
          </motion.div>

          <motion.form
            onSubmit={handleSubmit(onSubmit)}
            noValidate
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.16, ease: [0.2, 0, 0, 1] }}
            className="mt-6 flex flex-col gap-4"
            aria-describedby={error ? 'login-error' : undefined}
          >
            <AnimatePresence>
              {error && (
                <motion.div
                  id="login-error"
                  role="alert"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto', x: [0, -6, 6, -3, 0] }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex items-start gap-2.5 rounded-xl border border-error/30 bg-error-bg px-3.5 py-3 text-sm text-error-text">
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <TextField
              label={t.auth.email}
              fullWidth
              autoComplete="username"
              error={!!errors.email}
              helperText={errors.email?.message}
              {...register('email')}
              slotProps={{
                htmlInput: { dir: 'ltr', inputMode: 'email', className: 'text-end' },
                input: { startAdornment: <InputAdornment position="start"><Mail className="size-[18px] text-ink-2" /></InputAdornment> },
              }}
            />
            <TextField
              label={t.auth.password}
              fullWidth
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              error={!!errors.password}
              helperText={errors.password?.message}
              {...register('password')}
              slotProps={{
                htmlInput: { dir: 'ltr', className: 'text-end' },
                input: {
                  startAdornment: <InputAdornment position="start"><Lock className="size-[18px] text-ink-2" /></InputAdornment>,
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton size="small" onClick={() => setShow((s) => !s)} aria-label={show ? t.auth.hidePassword : t.auth.showPassword} aria-pressed={show}>
                        {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FormControlLabel control={<Checkbox size="small" checked={watch('remember')} onChange={(e) => setValue('remember', e.target.checked)} />} label={<span className="text-sm text-ink-2s">{t.auth.remember}</span>} />
              <button type="button" onClick={() => setForgot(true)} className="text-sm font-bold text-action hover:underline">{t.auth.forgot}</button>
            </div>
            <Button type="submit" variant="contained" size="large" disabled={isSubmitting} endIcon={!isSubmitting && <ArrowLeft className="size-5" />} sx={{ mt: 1 }}>
              {isSubmitting ? (
                <span className="inline-flex items-center gap-2.5">
                  <span className="size-4 rounded-full border-2 border-current border-t-transparent motion-safe:animate-[kh-spin_.8s_linear_infinite]" aria-hidden />
                  {t.auth.submitting}
                </span>
              ) : t.auth.submit}
            </Button>
            <p className="text-center text-xs text-ink-2">{t.auth.secureNote}</p>
          </motion.form>
        </div>

        <footer className="text-center text-xs text-ink-2">© {new Date().getFullYear()} {t.app.name} · {t.app.demo}</footer>
      </main>

      {/* Visual side (end / left in RTL) */}
      <aside className="order-first h-[230px] p-3 sm:h-[280px] lg:order-none lg:h-auto lg:flex-1 lg:p-4" aria-hidden>
        <div className="size-full overflow-hidden rounded-[24px] lg:rounded-[28px]">
          <LoginVisual compact={!desktop} />
        </div>
      </aside>

      <ForgotDialog open={forgot} onClose={() => setForgot(false)} initialEmail={watch('email')} />
    </div>
  );
}

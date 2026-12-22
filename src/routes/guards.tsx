import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuthStore, useCan } from '@/store/authStore';
import { services } from '@/services';
import { Preloader } from '@/components/feedback/Preloader';
import { AccessDenied, ErrorState } from '@/components/feedback/States';
import type { Permission } from '@/types/domain';
import { t } from '@/i18n';

/** Requires a (demo) session and loads roles so permission checks are available. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const session = useAuthStore((s) => s.session);
  const rolesLoaded = useAuthStore((s) => s.roles.length > 0);
  const setRoles = useAuthStore((s) => s.setRoles);
  const signOut = useAuthStore((s) => s.signOut);
  const loc = useLocation();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!session) return;
    if (new Date(session.expiresAt).getTime() < Date.now()) { signOut(); return; }
    if (rolesLoaded) return;
    let cancelled = false;
    // Two silent retries before surfacing a retryable error (keeps the requested route; never bounces to /login).
    const load = (left: number): Promise<void> =>
      services.admins.roles().then((r) => { if (!cancelled) setRoles(r); }).catch(() => (left > 0 && !cancelled ? load(left - 1) : setFailed(true)));
    void load(2);
    return () => { cancelled = true; };
  }, [session, rolesLoaded, setRoles, signOut, attempt]);

  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (failed) return <div className="grid min-h-dvh place-items-center bg-canvas p-6"><div className="kh-card w-full max-w-md"><ErrorState onRetry={() => { setFailed(false); setAttempt((a) => a + 1); }} /></div></div>;
  if (!rolesLoaded) return <Preloader label="جارٍ تجهيز لوحة الإدارة…" />;
  return <>{children}</>;
}

export function RequirePerm({ perm, children }: { perm: Permission | Permission[]; children: ReactNode }) {
  const can = useCan();
  return can(perm) ? <>{children}</> : <AccessDenied />;
}

/** Inline permission gate for actions: renders fallback (or nothing) when not permitted. */
export function Can({ perm, children, fallback = null }: { perm: Permission | Permission[]; children: ReactNode; fallback?: ReactNode }) {
  const can = useCan();
  return <>{can(perm) ? children : fallback}</>;
}

export const restrictedHint = t.common.restrictedHint;

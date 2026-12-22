/**
 * Demo session store. Only the session token metadata is persisted (localStorage when "remember me",
 * sessionStorage otherwise). Passwords are never stored anywhere.
 */
import { create } from 'zustand';
import type { AdminRow, Session } from '@/services/contracts';
import type { Permission, Role } from '@/types/domain';
import { setActorProvider } from '@/mocks/db';
import { setTokenProvider } from '@/services/api/http';

const KEY = 'khodny-admin-session';

interface Persisted { session: Session; admin: AdminRow; viewAsRoleId?: string }

function readPersisted(): Persisted | null {
  try {
    const raw = localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Persisted;
    if (new Date(p.session.expiresAt).getTime() < Date.now()) {
      localStorage.removeItem(KEY);
      sessionStorage.removeItem(KEY);
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

function write(p: Persisted | null) {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem(KEY);
  if (p) (p.session.remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(p));
}

interface AuthState {
  session: Session | null;
  admin: AdminRow | null;
  roles: Role[];
  viewAsRoleId?: string;
  signIn: (session: Session, admin: AdminRow) => void;
  signOut: () => void;
  setRoles: (roles: Role[]) => void;
  setViewAs: (roleId?: string) => void;
  permissions: () => Permission[];
  effectiveRole: () => Role | undefined;
}

const initial = readPersisted();

export const useAuthStore = create<AuthState>((set, get) => ({
  session: initial?.session ?? null,
  admin: initial?.admin ?? null,
  viewAsRoleId: initial?.viewAsRoleId,
  roles: [],
  signIn: (session, admin) => {
    write({ session, admin });
    set({ session, admin, viewAsRoleId: undefined });
  },
  signOut: () => {
    write(null);
    set({ session: null, admin: null, viewAsRoleId: undefined });
  },
  setRoles: (roles) => set({ roles }),
  setViewAs: (roleId) => {
    const { session, admin } = get();
    if (session && admin) write({ session, admin, viewAsRoleId: roleId });
    set({ viewAsRoleId: roleId });
  },
  effectiveRole: () => {
    const { roles, admin, viewAsRoleId } = get();
    return roles.find((r) => r.id === (viewAsRoleId ?? admin?.roleId));
  },
  permissions: () => get().effectiveRole()?.permissions ?? [],
}));

setActorProvider(() => useAuthStore.getState().admin?.id ?? 'AD-01');
setTokenProvider(() => useAuthStore.getState().session?.token);

/** Permission hook — UI hides/disables actions the current (or previewed) role cannot perform. */
export function useCan() {
  const roles = useAuthStore((s) => s.roles);
  const admin = useAuthStore((s) => s.admin);
  const viewAs = useAuthStore((s) => s.viewAsRoleId);
  const role = roles.find((r) => r.id === (viewAs ?? admin?.roleId));
  const perms = new Set(role?.permissions ?? []);
  return (p: Permission | Permission[]) => (Array.isArray(p) ? p.some((x) => perms.has(x)) : perms.has(p));
}

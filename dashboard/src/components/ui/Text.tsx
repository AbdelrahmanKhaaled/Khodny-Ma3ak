import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Tooltip } from '@mui/material';
import { Copy, Check } from 'lucide-react';
import { fmtMoney } from '@/utils/format';
import { initials } from '@/utils/format';
import { t } from '@/i18n';

/** Identifier / phone / email rendered as an isolated LTR run so it never reorders inside Arabic text. */
export function Ltr({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <bdi dir="ltr" className={`ltr-run tabular ${className}`}>{children}</bdi>;
}

export function IdText({ id, to, copy, className = '' }: { id: string; to?: string; copy?: boolean; className?: string }) {
  const [done, setDone] = useState(false);
  const inner = <Ltr className={`font-bold tracking-wide ${to ? 'text-action hover:underline' : 'text-ink'} ${className}`}>{id}</Ltr>;
  return (
    <span className="inline-flex items-center gap-1">
      {to ? <Link to={to} onClick={(e) => e.stopPropagation()}>{inner}</Link> : inner}
      {copy && (
        <Tooltip title={done ? t.common.copied : t.common.copy}>
          <button
            type="button"
            aria-label={`${t.common.copy} ${id}`}
            className="rounded p-0.5 text-ink-2 hover:bg-highlight hover:text-ink"
            onClick={(e) => {
              e.stopPropagation();
              void navigator.clipboard?.writeText(id);
              setDone(true);
              setTimeout(() => setDone(false), 1400);
            }}
          >
            {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
          </button>
        </Tooltip>
      )}
    </span>
  );
}

export function Money({ value, className = '' }: { value: number | undefined | null; className?: string }) {
  if (value === undefined || value === null) return <span className="text-ink-2">—</span>;
  return <span className={`tabular font-extrabold whitespace-nowrap ${className}`}>{fmtMoney(value)}</span>;
}

const avatarTones = ['bg-highlight text-action', 'bg-success-bg text-success-text', 'bg-warning-bg text-warning-text', 'bg-neutral-bg text-ink-2s'];
export function Avatar({ name, size = 36, className = '' }: { name: string; size?: number; className?: string }) {
  const tone = avatarTones[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % avatarTones.length];
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.36 }} className={`inline-grid shrink-0 place-items-center rounded-full font-bold ${tone} ${className}`}>
      {initials(name)}
    </span>
  );
}

export function PersonCell({ name, sub, to }: { name: string; sub?: ReactNode; to?: string }) {
  const body = (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={name} size={32} />
      <span className="flex min-w-0 flex-col">
        <span className={`truncate font-bold ${to ? 'text-ink hover:text-action' : 'text-ink'}`}>{name}</span>
        {sub && <span className="truncate text-xs text-ink-2">{sub}</span>}
      </span>
    </span>
  );
  return to ? <Link to={to} onClick={(e) => e.stopPropagation()} className="min-w-0">{body}</Link> : body;
}

import logoUrl from '@/assets/brand/logo.svg';
import { t } from '@/i18n';

/**
 * The ORIGINAL brand SVG, rendered unmodified. Its wordmark is dark navy, so on dark surfaces it always sits
 * inside a light container ("plate") rather than being recoloured.
 */
export function Logo({ className = 'h-10', plate = false, plateClassName = '' }: { className?: string; plate?: boolean; plateClassName?: string }) {
  const img = <img src={logoUrl} alt={t.app.name} className={`${className} w-auto select-none object-contain`} draggable={false} />;
  if (!plate) return img;
  return <span className={`inline-flex items-center justify-center rounded-xl bg-white px-3 py-2 ${plateClassName}`}>{img}</span>;
}

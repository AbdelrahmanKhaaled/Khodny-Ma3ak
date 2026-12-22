/**
 * Login hero: the approved road illustration with an animated SVG layer drawn in the image's own coordinate
 * space (so routes and pins stay aligned at any aspect ratio). Infinite ambient motion uses only
 * transform / opacity / stroke-dashoffset and SVG motion along a path; all of it stops under reduced motion.
 */
import { useEffect, useRef } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { Package, Globe2, Users } from 'lucide-react';
import road from '@/assets/images/road-landscape.webp';
import { Logo } from '@/components/ui/Logo';
import { t } from '@/i18n';

const IW = 1407;
const IH = 1118;
const ROUTE = 'M 905 790 C 830 712, 640 712, 590 612 S 548 398, 640 300 S 860 180, 1010 214';
const ROUTE_B = 'M 590 612 C 520 560, 470 520, 470 450';

function Pin({ x, y, delay = 0, tone = 'var(--kh-action)', size = 1 }: { x: number; y: number; delay?: number; tone?: string; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <g className="motion-safe:animate-[kh-float_5.5s_ease-in-out_infinite]" style={{ animationDelay: `${delay}s`, transformBox: 'fill-box' }}>
        <ellipse cx="0" cy="4" rx="14" ry="4.5" fill="#091F33" opacity=".18" />
        <circle r="16" fill={tone} opacity=".25" className="motion-safe:animate-[kh-pulse-ring_2.8s_ease-out_infinite]" style={{ transformOrigin: 'center', transformBox: 'fill-box', animationDelay: `${delay}s` }} />
        <path d="M0 0 C -15 -20 -17 -36 0 -42 C 17 -36 15 -20 0 0 Z" fill={tone} stroke="#fff" strokeWidth="3" />
        <circle cy="-27" r="7" fill="#fff" />
      </g>
    </g>
  );
}

export function LoginVisual({ compact }: { compact?: boolean }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 60, damping: 18 });
  const sy = useSpring(my, { stiffness: 60, damping: 18 });
  const imgX = useTransform(sx, (v) => v * -8);
  const imgY = useTransform(sy, (v) => v * -6);
  const fgX = useTransform(sx, (v) => v * 10);
  const fgY = useTransform(sy, (v) => v * 8);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || compact) return;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      mx.set(((e.clientX - r.left) / r.width - 0.5) * 2);
      my.set(((e.clientY - r.top) / r.height - 0.5) * 2);
    };
    const onLeave = () => { mx.set(0); my.set(0); };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave); };
  }, [reduce, compact, mx, my]);

  return (
    <div ref={ref} className="relative isolate size-full overflow-hidden bg-[#D7E9F7]">
      {/* Layer 1: approved illustration (slight parallax) */}
      <motion.svg style={{ x: imgX, y: imgY, scale: 1.03 }} viewBox={`0 0 ${IW} ${IH}`} preserveAspectRatio="xMaxYMax slice" className="absolute inset-0 size-full" aria-hidden>
        <image href={road} width={IW} height={IH} />
        {/* ambient sun glow */}
        <defs>
          <radialGradient id="kh-sun" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity=".9" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="922" cy="318" r="190" fill="url(#kh-sun)" className="motion-safe:animate-[kh-drift_14s_ease-in-out_infinite]" style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
      </motion.svg>

      {/* Layer 2: routes, travelling indicators and pins */}
      <motion.svg style={{ x: fgX, y: fgY }} viewBox={`0 0 ${IW} ${IH}`} preserveAspectRatio="xMaxYMax slice" className="absolute inset-0 size-full" aria-hidden>
        <path d={ROUTE} fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="10" strokeLinecap="round" />
        <path id="kh-route" d={ROUTE} fill="none" stroke="#1769AA" strokeWidth="4" strokeLinecap="round" strokeDasharray="14 16" className="motion-safe:animate-[kh-dash_9s_linear_infinite]" />
        <path id="kh-route-b" d={ROUTE_B} fill="none" stroke="#12304A" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round" strokeDasharray="4 10" className="motion-safe:animate-[kh-dash_12s_linear_infinite]" />
        {!reduce &&
          [0, 4.6, 9.2].map((b, i) => (
            <g key={i}>
              <g>
                <circle r={i === 0 ? 11 : 7} fill="#fff" stroke={i === 0 ? '#12304A' : '#1769AA'} strokeWidth="3" />
                {i === 0 && <rect x="-4.5" y="-4.5" width="9" height="9" rx="2" fill="#12304A" />}
                <animateMotion dur="13.8s" begin={`${b}s`} repeatCount="indefinite" rotate="auto" keyPoints="0;1" keyTimes="0;1" calcMode="linear">
                  <mpath href="#kh-route" />
                </animateMotion>
              </g>
            </g>
          ))}
        <Pin x={905} y={790} tone="#12304A" />
        <Pin x={590} y={612} delay={0.8} size={0.85} />
        <Pin x={470} y={450} delay={1.6} size={0.7} tone="#65A9D4" />
        <Pin x={1010} y={214} delay={2.2} size={0.9} />
      </motion.svg>

      {/* Legibility veil for the headline over the sky (soft, top only) */}
      {!compact && <div className="pointer-events-none absolute inset-x-0 top-0 h-[58%] bg-[linear-gradient(180deg,rgba(215,233,247,.92)_0%,rgba(215,233,247,.7)_55%,rgba(215,233,247,0)_100%)]" aria-hidden />}

      {/* Layer 3: brand content */}
      <div className={`relative z-[1] flex h-full flex-col ${compact ? 'items-center justify-center p-6' : 'p-10 xl:p-14'}`}>
        <div className="motion-safe:animate-[kh-float_7s_ease-in-out_infinite]">
          <Logo plate className={compact ? 'h-11' : 'h-14'} plateClassName="rounded-2xl px-5 py-3 shadow-[0_18px_40px_-18px_rgba(9,31,51,.45)] ring-1 ring-[#12304A]/8" />
        </div>
        {!compact && (
          <div className="mt-8 max-w-md">
            <h2 className="text-[30px] font-extrabold leading-[1.25] text-[#091F33] xl:text-[34px]">
              كل رحلة فرصة<br />
              <span className="text-[#1769AA]">لشحنة أو توصيلة.</span>
            </h2>
            <p className="mt-3 text-[15px] leading-7 text-[#12304A]/80">لوحة تشغيل واحدة لمتابعة الرحلات، الطلبات والتفاوض، التحقق، الاشتراكات والبلاغات.</p>
            <ul className="mt-6 flex flex-wrap gap-2">
              {([['local_shipping', Package], ['international_shipping', Globe2], ['passenger_rides', Users]] as const).map(([k, Icon]) => (
                <li key={k} className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-xs font-bold text-[#12304A] ring-1 ring-[#12304A]/10">
                  <Icon className="size-3.5 text-[#1769AA]" aria-hidden />
                  {t.services[k]}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

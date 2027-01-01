import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import { ArrowUp, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { GlassButton } from '@/components/liquid-glass';

export type CorbelPalette = 'mono' | 'pastel' | 'ocean' | 'sage';
export type CorbelTheme = 'light' | 'dark';

export const CORBEL_PALETTES: {
  id: CorbelPalette;
  label: string;
  swatches: [string, string, string];
}[] = [
  { id: 'mono', label: 'Mono', swatches: ['#121212', '#e2e2de', '#ffffff'] },
  { id: 'pastel', label: 'Pastel', swatches: ['#a9d2f1', '#a7e1ca', '#f6b4a3'] },
  { id: 'ocean', label: 'Ocean', swatches: ['#173f5f', '#9fcbef', '#9fdce0'] },
  { id: 'sage', label: 'Sage', swatches: ['#234a3a', '#bfe0c4', '#ece2a8'] },
];

const PALETTE_STORAGE_KEY = 'bexo_corbel_palette';
const PALETTE_EVENT = 'bexo:corbel-palette-change';

const isCorbelPalette = (value: string | null): value is CorbelPalette =>
  value === 'mono' || value === 'pastel' || value === 'ocean' || value === 'sage';

export function useCorbelPalette() {
  const [palette, setPaletteState] = useState<CorbelPalette>(() => {
    try {
      const saved = localStorage.getItem(PALETTE_STORAGE_KEY);
      if (isCorbelPalette(saved)) return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'mono';
  });

  useEffect(() => {
    const onCustom = (e: Event) => {
      const next = (e as CustomEvent<CorbelPalette>).detail;
      if (isCorbelPalette(next)) setPaletteState(next);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === PALETTE_STORAGE_KEY && isCorbelPalette(e.newValue)) {
        setPaletteState(e.newValue);
      }
    };
    window.addEventListener(PALETTE_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PALETTE_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setPalette = (next: CorbelPalette) => {
    setPaletteState(next);
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
    window.dispatchEvent(new CustomEvent<CorbelPalette>(PALETTE_EVENT, { detail: next }));
  };

  return { palette, setPalette };
}

/* ── Corbel motion curves (calm, fast arrival, long settle) ─────────────── */
export const CORBEL_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const CORBEL_IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1];
export const CORBEL_BACK: [number, number, number, number] = [0.22, 1, 0.36, 1];

const fillY = (v: number, max: number) => (1 - Math.min(1, max > 0 ? v / max : 0)) * 100;

/* ── Ambient drifting mesh backdrop ─────────────────────────────────────── */
export function CorbelMesh() {
  return (
    <div className="cb-mesh pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

/* ── Compact 4-palette swatch picker ────────────────────────────────────── */
export function CorbelPalettePicker({
  palette,
  onChange,
  compact = false,
  className = '',
}: {
  palette: CorbelPalette;
  onChange: (p: CorbelPalette) => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Color palette"
      className={`cb-palette-picker inline-flex items-center gap-1 rounded-full p-1 ${className}`}
    >
      {CORBEL_PALETTES.map((p) => {
        const active = p.id === palette;
        return (
          <GlassButton
            key={p.id}
            type="button"
            onClick={() => onChange(p.id)}
            aria-label={`${p.label} palette`}
            aria-pressed={active}
            title={`${p.label} palette`}
            className={`cb-palette-swatch inline-flex items-center justify-center rounded-full transition-transform cursor-pointer ${
              compact ? 'h-6 w-6' : 'h-7 px-2 gap-1.5 text-[11px] font-semibold'
            } ${active ? 'is-active' : ''}`}
           size="sm" tint={0.5}>
            <span className="inline-flex items-center -space-x-1" aria-hidden="true">
              {p.swatches.map((hex, idx) => (
                <span
                  key={idx}
                  className="h-3 w-3 rounded-full border border-black/15"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
            {!compact && <span>{p.label}</span>}
          </GlassButton>
        );
      })}
    </div>
  );
}

/* ── Animated count-up number ───────────────────────────────────────────── */
export function CorbelCount({
  value,
  format,
  duration = 1.15,
  delay = 0,
  className,
}: {
  value: number;
  format: (n: number) => string;
  duration?: number;
  delay?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const c = animate(mv, value, { duration, delay, ease: [0.33, 1, 0.68, 1] });
    return () => c.stop();
  }, [value, duration, delay, reduce, mv]);
  return <motion.span className={className}>{text}</motion.span>;
}

/* ── Delta arrow badge ──────────────────────────────────────────────────── */
export function CorbelDelta({
  value,
  suffix = '%',
  neutralLabel,
}: {
  value: number | null;
  suffix?: string;
  neutralLabel?: string;
}) {
  if (value === null) {
    return (
      <span className="cb-delta is-neutral">
        {neutralLabel ?? '—'}
      </span>
    );
  }
  const down = value < 0;
  return (
    <span className={`cb-delta ${down ? 'is-down' : ''}`}>
      <ArrowUp size={11} strokeWidth={2.5} aria-hidden="true" />
      <span className="sr-only">{down ? 'down ' : 'up '}</span>
      {Math.abs(value)}
      {suffix}
    </span>
  );
}

/* ── Info icon with accessible tooltip ──────────────────────────────────── */
export function CorbelInfoDot({ text }: { text: string }) {
  return (
    <span
      className="cb-faint inline-grid place-items-center rounded-full cursor-help"
      tabIndex={0}
      role="note"
      aria-label={text}
      title={text}
    >
      <Info size={13} aria-hidden="true" />
    </span>
  );
}

/* ── Equal-column segmented control with sliding pill ───────────────────── */
export function CorbelSegmented<T extends string>({
  items,
  value,
  onChange,
  label,
  small = false,
  tabs = false,
  counts,
}: {
  items: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  small?: boolean;
  tabs?: boolean;
  counts?: Partial<Record<T, number>>;
}) {
  const activeIdx = Math.max(0, items.findIndex((x) => x.id === value));
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const nextIdx = (activeIdx + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length;
    const next = items[nextIdx];
    if (!next) return;
    onChange(next.id);
    e.currentTarget.querySelectorAll('button')[nextIdx]?.focus();
  };
  return (
    <div
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      onKeyDown={onKey}
      className="cb-well relative inline-grid auto-cols-fr grid-flow-col rounded-full p-[3px]"
    >
      <span
        className="pointer-events-none absolute inset-y-[3px] left-[3px]"
        style={{ width: `calc((100% - 6px) / ${items.length})` }}
        aria-hidden="true"
      >
        <motion.span
          className="cb-seg-thumb block h-full rounded-full"
          initial={false}
          animate={{ x: `${activeIdx * 100}%` }}
          transition={{ duration: 0.45, ease: CORBEL_EXPO }}
        />
      </span>
      {items.map((it) => {
        const on = it.id === value;
        const n = counts?.[it.id];
        return (
          <GlassButton
            key={it.id}
            type="button"
            role={tabs ? 'tab' : undefined}
            aria-selected={tabs ? on : undefined}
            aria-pressed={tabs ? undefined : on}
            tabIndex={tabs && !on ? -1 : 0}
            onClick={() => onChange(it.id)}
            className={`relative z-[1] inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-colors cursor-pointer ${
              small ? 'h-7 px-3 text-xs' : 'h-8 px-3.5 text-[12.5px]'
            } ${on ? 'cb-seg-label-active' : 'cb-muted hover:text-[var(--cb-text)]'}`}
           size="sm" tint={0.5}>
            {it.label}
            {n !== undefined && (
              <span
                className={`min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-[18px] transition-colors ${
                  on ? 'bg-[var(--cb-primary-soft)] text-[var(--cb-primary-ink)]' : 'cb-well cb-faint'
                }`}
              >
                {n}
              </span>
            )}
          </GlassButton>
        );
      })}
    </div>
  );
}

/* ── Reading-order landing card wrapper ─────────────────────────────────── */
export function CorbelLand({
  i = 0,
  className = '',
  children,
  label,
}: {
  i?: number;
  className?: string;
  children: ReactNode;
  label?: string;
}) {
  return (
    <motion.section
      aria-label={label}
      className={className}
      initial={{ opacity: 0, y: 20, scale: 0.988 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.72, ease: CORBEL_EXPO, delay: 0.04 + i * 0.06 }}
    >
      {children}
    </motion.section>
  );
}

/* ── Solid tinted Corbel KPI tile ───────────────────────────────────────── */
export function CorbelKpiTile({
  i,
  tone,
  label,
  tip,
  valueDisplay,
  meta,
  delta,
  to,
  footerLabel,
  loading = false,
  children,
}: {
  i: number;
  tone: 'sky' | 'mint' | 'lemon' | 'coral';
  label: string;
  tip: string;
  valueDisplay: ReactNode;
  meta: ReactNode;
  delta?: ReactNode;
  to: string;
  footerLabel: string;
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <motion.article
      className={`cb-tile cb-${tone} grid min-w-0 gap-3 px-5 pb-4 pt-[18px] max-sm:gap-2 max-sm:p-3.5`}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: CORBEL_BACK, delay: 0.14 + i * 0.06 }}
      whileHover={{ y: -3, transition: { duration: 0.35, ease: CORBEL_BACK } }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="cb-muted flex items-center gap-1.5 text-[12.5px] font-semibold">
          {label}
          <CorbelInfoDot text={tip} />
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="grid min-w-0 gap-1.5">
          <div className="whitespace-nowrap text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] max-sm:text-[22px] tabular-nums">
            {loading ? (
              <span className="inline-block h-7 w-20 rounded-lg bg-current/15 animate-pulse" />
            ) : (
              valueDisplay
            )}
          </div>
          <div className="cb-faint flex flex-wrap items-center gap-1.5 text-[12px]">
            {delta}
            <span className="truncate">{meta}</span>
          </div>
        </div>
        {children && (
          <div className="flex h-11 w-[84px] flex-none items-end justify-end max-sm:hidden" aria-hidden="true">
            {children}
          </div>
        )}
      </div>
      <Link
        to={to}
        className="cb-muted inline-flex w-full items-center gap-1.5 border-t border-dashed border-[var(--cb-line-2)] pt-2.5 text-left text-[12.5px] font-semibold underline decoration-[var(--cb-line-2)] underline-offset-[3px] hover:decoration-current max-sm:text-xs"
      >
        {footerLabel}
      </Link>
    </motion.article>
  );
}

/* ── Mini visualizations inside KPI tiles ───────────────────────────────── */
export function CorbelMiniBars({ values, delay = 0.25 }: { values: number[]; delay?: number }) {
  const safe = values.length > 0 ? values : [1, 2, 1];
  const max = Math.max(1, ...safe);
  return (
    <span className="flex h-[42px] items-stretch gap-[5px]">
      {safe.map((v, i) => (
        <span key={i} className="cb-well relative w-[12px] overflow-hidden rounded-[5px]">
          <motion.span
            className="absolute inset-0 rounded-[5px]"
            style={{ background: i === safe.length - 1 ? 'var(--cb-primary)' : 'var(--cb-c2)' }}
            initial={{ y: '100%' }}
            animate={{ y: `${fillY(v > 0 ? v * 0.92 : 0.08 * max, max)}%` }}
            transition={{ duration: 0.9, ease: CORBEL_EXPO, delay: delay + i * 0.07 }}
          />
        </span>
      ))}
    </span>
  );
}

export function CorbelSpark({ values, delay = 0.25 }: { values: number[]; delay?: number }) {
  const id = useId().replace(/:/g, '');
  const pts = values.length >= 2 ? values : [0, 0, 0, 0];
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const span = Math.max(1, hi - lo);
  const xy = pts.map((v, i) => [4 + (i * 76) / Math.max(1, pts.length - 1), 34 - ((v - lo) / span) * 26] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const end = xy[xy.length - 1] ?? [80, 20];
  return (
    <svg viewBox="0 0 84 40" className="h-10 w-[84px] overflow-visible">
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--cb-c1)', stopOpacity: 0.28 }} />
          <stop offset="1" style={{ stopColor: 'var(--cb-c1)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <motion.path
        d={`${line} L80 40 L4 40 Z`}
        fill={`url(#${id}g)`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.7, delay: delay + 0.45 }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke="var(--cb-c1)"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.15, ease: CORBEL_IN_OUT, delay }}
      />
      <motion.circle
        cx={end[0]}
        cy={end[1]}
        r={3.2}
        fill="var(--cb-surface)"
        stroke="var(--cb-c1)"
        strokeWidth={2.2}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.45, ease: CORBEL_BACK, delay: delay + 0.95 }}
      />
    </svg>
  );
}

export function CorbelMiniRing({
  share,
  delay = 0.25,
  centerLabel,
}: {
  share: number;
  delay?: number;
  centerLabel?: string;
}) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(share) ? share : 0));
  return (
    <span className="relative h-[46px] w-[46px]">
      <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
        <circle cx="22" cy="22" r="17" fill="none" strokeWidth={5} stroke="var(--cb-well)" />
        <motion.circle
          cx="22"
          cy="22"
          r="17"
          fill="none"
          strokeWidth={5}
          stroke="var(--cb-c3)"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: clamped }}
          transition={{ duration: 1.2, ease: CORBEL_IN_OUT, delay }}
        />
      </svg>
      <b className="absolute inset-0 grid place-items-center text-[10.5px] font-semibold">
        {centerLabel ?? (
          <CorbelCount value={clamped * 100} format={(n) => `${Math.round(n)}%`} duration={1.1} delay={delay} />
        )}
      </b>
    </span>
  );
}

export function CorbelEqualiser({ values, delay = 0.25 }: { values: number[]; delay?: number }) {
  const safe = values.length > 0 ? values : [0.2, 0.35, 0.5, 0.3, 0.6, 0.45, 0.7, 0.5];
  const max = Math.max(1, ...safe);
  return (
    <span className="flex h-[42px] items-stretch gap-[3px]">
      {safe.map((v, i) => (
        <span key={i} className="cb-well relative w-[5px] overflow-hidden rounded-[3px]">
          <motion.span
            className="absolute inset-0 rounded-[3px]"
            style={{ background: i === safe.length - 1 ? 'var(--cb-primary)' : 'var(--cb-c2)' }}
            initial={{ y: '100%' }}
            animate={{ y: `${fillY(Math.max(max * 0.14, v), max)}%` }}
            transition={{ duration: 0.85, ease: CORBEL_EXPO, delay: delay + i * 0.04 }}
          />
        </span>
      ))}
    </span>
  );
}

/* ── Semicircle performance gauge ───────────────────────────────────────── */
const GAUGE_TICKS = 31;
const GAUGE_ARC = 'M30 125 A90 90 0 0 1 210 125';
const GAUGE_TICK_LINES = Array.from({ length: GAUGE_TICKS }, (_, i) => {
  const a = Math.PI - (i / (GAUGE_TICKS - 1)) * Math.PI;
  const r1 = 104;
  const r2 = i % 5 === 0 ? 113 : 109;
  return {
    x1: 120 + r1 * Math.cos(a),
    y1: 125 - r1 * Math.sin(a),
    x2: 120 + r2 * Math.cos(a),
    y2: 125 - r2 * Math.sin(a),
  };
});

export function CorbelGauge({
  score,
  label = 'Fulfillment rate',
  deltaLabel,
  deltaDown = false,
  caption = 'of 100 points',
}: {
  score: number;
  label?: string;
  deltaLabel?: string;
  deltaDown?: boolean;
  caption?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(score) ? score : 0));
  const id = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const v = useMotionValue(0);
  const first = useRef(true);

  useEffect(() => {
    if (reduce) {
      v.set(clamped);
      return;
    }
    const c = animate(v, clamped, { duration: 1.45, delay: first.current ? 0.3 : 0, ease: CORBEL_IN_OUT });
    first.current = false;
    return () => c.stop();
  }, [clamped, reduce, v]);

  const len = useTransform(v, (x) => x / 100);
  const kx = useTransform(v, (x) => 120 + 90 * Math.cos(Math.PI - (x / 100) * Math.PI));
  const ky = useTransform(v, (x) => 125 - 90 * Math.sin(Math.PI - (x / 100) * Math.PI));
  const txt = useTransform(v, (x) => String(Math.round(x)));
  const [lit, setLit] = useState(-1);

  useMotionValueEvent(v, 'change', (x) => {
    const n = x > 0.5 ? Math.round((x / 100) * (GAUGE_TICKS - 1)) : -1;
    setLit((p) => (p === n ? p : n));
  });

  return (
    <div className="relative mx-auto mt-0.5 w-full max-w-[290px]">
      <svg
        viewBox="0 0 240 136"
        className="block h-auto w-full overflow-visible"
        role="img"
        aria-label={`${label} ${Math.round(clamped)} of 100`}
      >
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: 'var(--cb-c2)' }} />
            <stop offset=".55" style={{ stopColor: 'var(--cb-c1)' }} />
            <stop offset="1" style={{ stopColor: 'var(--cb-c4)' }} />
          </linearGradient>
        </defs>
        <g>
          {GAUGE_TICK_LINES.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="var(--cb-primary)"
              strokeWidth={2}
              strokeLinecap="round"
              style={{ opacity: i <= lit ? 0.85 : 0.14, transition: 'opacity .25s' }}
            />
          ))}
        </g>
        <path d={GAUGE_ARC} fill="none" stroke="var(--cb-well)" strokeWidth={16} strokeLinecap="round" />
        <motion.path
          d={GAUGE_ARC}
          fill="none"
          stroke={`url(#${id}g)`}
          strokeWidth={16}
          strokeLinecap="round"
          style={{ pathLength: len }}
        />
        <motion.circle r={10} cx={kx} cy={ky} fill="var(--cb-surface)" stroke="var(--cb-primary)" strokeWidth={3} />
        <motion.circle r={4} cx={kx} cy={ky} fill="var(--cb-primary)" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-0.5">
        <p className="flex items-center gap-1.5">
          <motion.b className="text-[34px] font-semibold leading-none tracking-[-0.035em]">{txt}</motion.b>
          {deltaLabel && (
            <span className={`cb-delta ${deltaDown ? 'is-down' : ''}`}>
              <ArrowUp size={11} strokeWidth={2.5} aria-hidden="true" />
              {deltaLabel}
            </span>
          )}
        </p>
        <small className="cb-faint text-xs">{caption}</small>
      </div>
    </div>
  );
}

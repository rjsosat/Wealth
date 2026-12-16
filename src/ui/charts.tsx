import type { ReactNode } from 'react';
import type { Cents } from '../model';
import type { Pace } from '../logic/pace';

const W = 360;

/** Gasto acumulado del mes, proyección punteada y línea de límite. */
export function PaceChart({ pace, height = 150 }: { pace: Pace; height?: number }) {
  const H = height;
  const pad = 6;
  const maxV = Math.max(pace.limit, pace.projected, pace.actual, 1) * 1.08;
  const x = (day: number) => pad + ((day - 0.5) / pace.daysInMonth) * (W - pad * 2);
  const y = (v: number) => H - pad - (v / maxV) * (H - pad * 2);
  const solid = pace.cumulative.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const dashed = pace.projectedLine.map((p, i) => `${i ? 'L' : 'M'}${x(Math.max(p.day, 0.5)).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const area = pace.cumulative.length ? `${solid}L${x(pace.cumulative.length).toFixed(1)},${H - pad}L${x(1).toFixed(1)},${H - pad}Z` : '';
  const color = `var(--${pace.status})`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Gasto acumulado del mes y proyección">
      <defs>
        <linearGradient id="paceFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {pace.limit > 0 && (
        <>
          <line x1={pad} x2={W - pad} y1={y(pace.limit)} y2={y(pace.limit)} stroke="var(--text-3)" strokeDasharray="2 4" strokeWidth="1.2" />
          <text x={W - pad} y={y(pace.limit) - 5} textAnchor="end" fontSize="11" fill="var(--text-2)">{pace.limitLabel}</text>
        </>
      )}
      {area && <path d={area} fill="url(#paceFill)" />}
      {dashed && <path d={dashed} fill="none" stroke={color} strokeWidth="2.5" strokeDasharray="5 5" strokeLinecap="round" opacity="0.7" />}
      {solid && <path d={solid} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
      {pace.cumulative.length > 0 && <circle cx={x(pace.cumulative.length)} cy={y(pace.actual)} r="4.5" fill={color} stroke="var(--surface)" strokeWidth="2" />}
    </svg>
  );
}

export function LineChart({ points, height = 120, color = 'var(--accent)' }: { points: { x: string; v: Cents }[]; height?: number; color?: string }) {
  const H = height;
  if (points.length < 2) return <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} />;
  const vs = points.map((p) => p.v);
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  const span = max - min || 1;
  const x = (i: number) => 4 + (i / (points.length - 1)) * (W - 8);
  const y = (v: number) => 8 + (1 - (v - min) / span) * (H - 16);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Historial">
      <defs>
        <linearGradient id="lineFill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${x(points.length - 1)},${H}L${x(0)},${H}Z`} fill="url(#lineFill)" />
      <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Donut({ slices, size = 168, children }: { slices: { value: number; color: string }[]; size?: number; children?: ReactNode }) {
  const total = slices.reduce((a, s) => a + s.value, 0);
  const r = 70;
  const C = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div style={{ position: 'relative', width: size, height: size, margin: '0 auto' }}>
      <svg viewBox="0 0 180 180" width={size} height={size} role="img" aria-label="Distribución por categoría">
        <circle cx="90" cy="90" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="20" />
        {total > 0 && slices.map((s, i) => {
          const len = (s.value / total) * C;
          const gap = slices.length > 1 ? Math.min(2, len / 3) : 0;
          const el = (
            <circle key={i} cx="90" cy="90" r={r} fill="none" stroke={s.color} strokeWidth="20"
              strokeDasharray={`${Math.max(0, len - gap)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 90 90)" />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{children}</div>
    </div>
  );
}

export function Bars({ bars, height = 110 }: { bars: { label: string; value: number; highlight?: boolean }[]; height?: number }) {
  const max = Math.max(...bars.map((b) => b.value), 1);
  const bw = W / bars.length;
  return (
    <svg viewBox={`0 0 ${W} ${height + 18}`} width="100%" height={height + 18} role="img" aria-label="Comparación mensual">
      {bars.map((b, i) => {
        const h = Math.max(2, (b.value / max) * height);
        return (
          <g key={i}>
            <rect x={i * bw + bw * 0.2} y={height - h} width={bw * 0.6} height={h} rx="5"
              fill={b.highlight ? 'var(--accent)' : 'var(--surface-2)'} />
            <text x={i * bw + bw / 2} y={height + 14} textAnchor="middle" fontSize="11" fill="var(--text-2)">{b.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

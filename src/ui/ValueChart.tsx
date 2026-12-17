import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { InvestmentDay } from '../logic/investments';
import { shortDate } from '../lib/dates';

const W = 360;
const H = 170;
const TOP = 18;
const BOTTOM = 22;

/** Línea de valor diario. Deslizar el dedo (o usar las flechas) muestra el valor de cada día. */
export function ValueChart({ points, positive, selected, onSelect, format }: {
  points: InvestmentDay[]; positive: boolean; selected: number | null; onSelect: (i: number | null) => void; format: (v: number) => string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  if (points.length < 2) return <p className="small muted" style={{ margin: '24px 0', textAlign: 'center' }}>Aún no hay suficientes días para dibujar el gráfico.</p>;

  const t = points.map((p) => Date.parse(p.date));
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const x = (i: number) => 4 + ((t[i] - t[0]) / (t[t.length - 1] - t[0])) * (W - 8);
  const y = (v: number) => TOP + (max === min ? 0.5 : 1 - (v - min) / (max - min)) * (H - TOP - BOTTOM);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const color = positive ? 'var(--pos)' : 'var(--neg)';

  const pick = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    onSelect(best);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Escape') onSelect(null);
    if (!step) return;
    e.preventDefault();
    onSelect(Math.min(points.length - 1, Math.max(0, (selected ?? points.length - 1) + step)));
  };

  return (
    <svg ref={ref} className="value-chart" viewBox={`0 0 ${W} ${H}`} width="100%" role="img" tabIndex={0}
      aria-label={`Valor del ${shortDate(points[0].date)} al ${shortDate(points[points.length - 1].date)}: de ${format(values[0])} a ${format(values[values.length - 1])}. Mínimo ${format(min)}, máximo ${format(max)}. Usa las flechas para ver cada día.`}
      onPointerDown={pick} onPointerMove={(e) => { if (e.buttons || e.pointerType === 'mouse') pick(e); }}
      onPointerUp={() => onSelect(null)} onPointerLeave={() => onSelect(null)} onPointerCancel={() => onSelect(null)} onKeyDown={key} onBlur={() => onSelect(null)}>
      <line x1="4" x2={W - 4} y1={y(values[0])} y2={y(values[0])} stroke="var(--text-3)" strokeDasharray="2 5" strokeWidth="1" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <text x="4" y="11" fontSize="11" fill="var(--text-2)">Máx. {format(max)}</text>
      <text x={W - 4} y="11" textAnchor="end" fontSize="11" fill="var(--text-2)">Mín. {format(min)}</text>
      <text x="4" y={H - 5} fontSize="11" fill="var(--text-2)">{shortDate(points[0].date)}</text>
      <text x={W - 4} y={H - 5} textAnchor="end" fontSize="11" fill="var(--text-2)">{shortDate(points[points.length - 1].date)}</text>
      {selected != null && points[selected] && (
        <>
          <line x1={x(selected)} x2={x(selected)} y1={TOP - 2} y2={H - BOTTOM + 4} stroke="var(--text-2)" strokeWidth="1" />
          <circle cx={x(selected)} cy={y(points[selected].value)} r="5" fill={color} stroke="var(--surface)" strokeWidth="2" />
        </>
      )}
    </svg>
  );
}

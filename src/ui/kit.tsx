import { useEffect, useState, type ReactNode } from 'react';
import type { Category, Cents, MonthKey } from '../model';
import { formatMoney, parseMoney, type MoneyOpts } from '../lib/money';
import { monthLabel, shiftMonth } from '../lib/dates';
import { useStore } from '../store/store';
import { dismissToast, registerToastHost, toast, type ToastMessage } from './toast';

export function Money({ c, className = '', ...opts }: { c: Cents; className?: string } & MoneyOpts) {
  const { data } = useStore();
  return <span className={`num ${className}`}>{formatMoney(c, data.settings.currency, opts)}</span>;
}

export function useMoney() {
  const { data } = useStore();
  return (c: Cents, opts?: MoneyOpts) => formatMoney(c, data.settings.currency, opts);
}

export function Header({ title, onBack, right, sub }: { title: string; onBack?: () => void; right?: ReactNode; sub?: boolean }) {
  return (
    <div className={`screen-header${sub || onBack ? ' sub' : ''}`}>
      {onBack && <button className="icon-btn" onClick={onBack} aria-label="Volver">‹ Volver</button>}
      <h1>{title}</h1>
      {right}
    </div>
  );
}

/** Con `onOpen`, toda la tarjeta abre algo: un botón real la cubre y `action` queda por encima, sin anidar botones. */
export function Card({ title, action, children, flush, onOpen, openLabel }: {
  title?: string; action?: ReactNode; children: ReactNode; flush?: boolean; onOpen?: () => void; openLabel?: string;
}) {
  return (
    <section className={`card${flush ? ' flush' : ''}${onOpen ? ' tappable' : ''}`}>
      {onOpen && <button type="button" className="card-open" aria-label={openLabel ?? title} onClick={onOpen} />}
      {title && <div className="card-title" style={flush ? { padding: '12px 16px 0' } : undefined}><h2>{title}</h2>{action}</div>}
      {children}
    </section>
  );
}

export const CatBadge = ({ cat, size = 40 }: { cat?: Category; size?: number }) => (
  <span className="badge" style={{ width: size, height: size, fontSize: size * 0.5, background: `color-mix(in srgb, ${cat?.color ?? '#8a8f98'} 18%, transparent)` }}>
    {cat?.emoji ?? '❔'}
  </span>
);

export function Progress({ value, over }: { value: number; over?: boolean }) {
  return <div className={`progress${over ? ' over' : ''}`}><span style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} /></div>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function MonthSwitch({ month, onChange, max }: { month: MonthKey; onChange: (m: MonthKey) => void; max?: MonthKey }) {
  return (
    <div className="month-switch">
      <button className="icon-btn" aria-label="Mes anterior" onClick={() => onChange(shiftMonth(month, -1))}>‹</button>
      <strong>{monthLabel(month)}</strong>
      <button className="icon-btn" aria-label="Mes siguiente" disabled={!!max && month >= max} style={max && month >= max ? { opacity: 0.3 } : undefined}
        onClick={() => onChange(shiftMonth(month, 1))}>›</button>
    </div>
  );
}

/** `cross` cambia "Cerrar" por una ✕ a la derecha. */
export function Sheet({ title, onClose, children, right, cross }: { title: string; onClose: () => void; children: ReactNode; right?: ReactNode; cross?: boolean }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [onClose]);
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          {cross ? <div style={{ minWidth: 64 }} /> : <button className="icon-btn" onClick={onClose}>Cerrar</button>}
          <h3>{title}</h3>
          <div style={{ minWidth: 64, display: 'flex', justifyContent: 'flex-end' }}>{cross ? <button className="icon-btn" aria-label="Cerrar" onClick={onClose}>✕</button> : right}</div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

/** Input de monto que trabaja en centavos. Muestra texto libre y valida al salir. */
export function MoneyInput({ value, onChange, big, placeholder = '0.00', allowNegative }: {
  value: Cents | null; onChange: (c: Cents | null) => void; big?: boolean; placeholder?: string; allowNegative?: boolean;
}) {
  const [text, setText] = useState(value == null ? '' : (Math.abs(value) / 100).toFixed(2));
  useEffect(() => {
    const parsed = parseMoney(text);
    if (parsed !== (value == null ? null : allowNegative ? value : Math.abs(value))) {
      setText(value == null ? '' : ((allowNegative ? value : Math.abs(value)) / 100).toFixed(2));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input className={`input${big ? ' amount' : ''}`} inputMode="decimal" placeholder={placeholder} value={text}
      onChange={(e) => { setText(e.target.value); const p = parseMoney(e.target.value); onChange(p == null ? null : allowNegative ? p : Math.abs(p)); }} />
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="toggle-row">
      <span>{label}{hint && <div className="small faint">{hint}</div>}</span>
      <span className="switch"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /></span>
    </label>
  );
}

export function Empty({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return <div className="empty"><div className="e">{emoji}</div><p style={{ fontWeight: 650, color: 'var(--text)' }}>{title}</p>{children}</div>;
}

export function CategoryPicker({ value, onPick, filter }: { value?: string; onPick: (id: string) => void; filter?: (c: Category) => boolean }) {
  const { data } = useStore();
  const groups: [Category['group'], string][] = [['spending', 'Gastos'], ['bills', 'Facturas y servicios'], ['income', 'Ingresos'], ['transfer', 'Transferencias']];
  return (
    <>
      {groups.map(([g, label]) => {
        const cats = data.categories.filter((c) => c.group === g && (!filter || filter(c)));
        if (!cats.length) return null;
        return (
          <div key={g}>
            <div className="section-label">{label}</div>
            <div className="cat-grid">
              {cats.map((c) => (
                <button key={c.id} className={`cat-cell${c.id === value ? ' on' : ''}`} onClick={() => onPick(c.id)}>
                  <CatBadge cat={c} size={36} />
                  <span style={{ textAlign: 'center', lineHeight: 1.2 }}>{c.name}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

export { toast };
export function ToastHost() {
  const [msg, setMsg] = useState<ToastMessage | null>(null);
  useEffect(() => { registerToastHost(setMsg); return () => registerToastHost(null); }, []);
  return msg ? (
    <div className="toast" role="status">
      {msg.text}
      {msg.action && <button onClick={() => { msg.action!.run(); dismissToast(); }}>{msg.action.label}</button>}
    </div>
  ) : null;
}

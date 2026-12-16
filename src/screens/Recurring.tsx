import { useMemo, useState } from 'react';
import type { Cents, Frequency, Recurring as Rec, RecurringBucket } from '../model';
import { uid } from '../model';
import { useLookups, useStore } from '../store/store';
import { Card, CatBadge, CategoryPicker, Empty, Field, Header, Money, MoneyInput, Segmented, Sheet, Toggle, toast, useMoney } from '../ui/kit';
import { bucketLabel, detectRecurring, formatFrequency, monthlyEquivalent, occurrencesBetween, periodSuffix, type RecurringCandidate } from '../logic/recurring';
import { addDays, dayLabel, daysInMonth, monthLabel, monthOf, monthRange, parseISO, shiftMonth } from '../lib/dates';

type View = 'upcoming' | 'all' | 'calendar';

export function Recurring() {
  const { data, today, actions } = useStore();
  const { cat } = useLookups();
  const money = useMoney();
  const [view, setView] = useState<View>('upcoming');
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const [candidates, setCandidates] = useState<RecurringCandidate[] | null>(null);

  const active = data.recurring.filter((r) => r.active);
  const monthlyOut = active.filter((r) => r.amount < 0 && r.bucket !== 'transfer').reduce((a, r) => a + monthlyEquivalent(-r.amount, r.frequency), 0);
  const monthlyIn = active.filter((r) => r.amount > 0).reduce((a, r) => a + monthlyEquivalent(r.amount, r.frequency), 0);

  const upcoming = useMemo(() => active
    .flatMap((r) => occurrencesBetween(r, addDays(today, -1), addDays(today, 30)).map((date) => ({ r, date })))
    .sort((a, b) => a.date.localeCompare(b.date)), [active, today]);

  const runDetection = () => {
    const keys = new Set(data.recurring.map((r) => r.matchKey).filter(Boolean) as string[]);
    const found = detectRecurring(data.transactions, data.categories, keys, new Set(data.dismissedRecurring), today);
    if (!found.length) toast('No se encontraron nuevos recurrentes');
    else setCandidates(found);
  };

  return (
    <>
      <Header title="Recurrentes" right={<button className="icon-btn filled" aria-label="Agregar recurrente" onClick={() => setEditing('new')}>＋</button>} />
      <Card>
        <div className="grid2">
          <div className="stat"><div className="label">Cargos al mes</div><div className="value"><Money c={monthlyOut} whole /></div></div>
          <div className="stat"><div className="label">Ingresos al mes</div><div className="value pos"><Money c={monthlyIn} whole /></div></div>
        </div>
        <button className="btn secondary" style={{ marginTop: 14 }} onClick={runDetection}>🔎 Detectar recurrentes</button>
      </Card>

      <Segmented value={view} onChange={setView} options={[['upcoming', 'Próximos'], ['all', 'Todos'], ['calendar', 'Calendario']]} />

      {view === 'upcoming' && (
        upcoming.length === 0 ? <Empty emoji="🗓️" title="Nada en los próximos 30 días" /> : (
          <div className="card flush">
            {upcoming.map(({ r, date }) => (
              <button className="row" key={r.id + date} onClick={() => setEditing(r)}>
                <CatBadge cat={cat.get(r.categoryId)} />
                <div className="grow"><div className="title">{r.name}</div><div className="sub">{dayLabel(date, today)} · {formatFrequency(r.frequency)}</div></div>
                <div className={`amount ${r.amount > 0 ? 'pos' : ''}`}>{r.estimate ? '~ ' : ''}<Money c={r.amount} sign /></div>
              </button>
            ))}
          </div>
        )
      )}

      {view === 'all' && <AllList onEdit={setEditing} />}
      {view === 'calendar' && <CalendarView onEdit={setEditing} />}

      {editing && <RecurringSheet value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {candidates && (
        <Sheet title="Sugerencias" onClose={() => setCandidates(null)}>
          <p className="muted small">Encontramos estos cargos que se repiten. Confirma los que quieras seguir.</p>
          <div className="card flush">
            {candidates.map((c) => (
              <div className="row" key={c.matchKey}>
                <CatBadge cat={cat.get(c.categoryId)} />
                <div className="grow">
                  <div className="title">{c.name}</div>
                  <div className="sub">{formatFrequency(c.frequency)} · {c.estimate ? '~ ' : ''}{money(c.amount)} · {c.transactionIds.length} veces</div>
                </div>
                <button className="icon-btn" aria-label="Descartar" onClick={() => {
                  actions.dismissCandidate(c.matchKey);
                  const rest = candidates.filter((x) => x.matchKey !== c.matchKey);
                  setCandidates(rest.length ? rest : null);
                }}>✕</button>
                <button className="icon-btn" aria-label="Confirmar" onClick={() => {
                  actions.acceptCandidates([c]);
                  const rest = candidates.filter((x) => x.matchKey !== c.matchKey);
                  setCandidates(rest.length ? rest : null);
                  toast(`${c.name} agregado`);
                }}>✓</button>
              </div>
            ))}
          </div>
          <button className="btn" onClick={() => { actions.acceptCandidates(candidates); toast(`${candidates.length} recurrentes agregados`); setCandidates(null); }}>
            Confirmar todos
          </button>
        </Sheet>
      )}
    </>
  );
}

function AllList({ onEdit }: { onEdit: (r: Rec) => void }) {
  const { data } = useStore();
  const { cat } = useLookups();
  const order: RecurringBucket[] = ['income', 'bill', 'subscription', 'transfer', 'other'];
  const inactive = data.recurring.filter((r) => !r.active);
  return (
    <>
      {order.map((b) => {
        const list = data.recurring.filter((r) => r.active && r.bucket === b).sort((x, y) => x.amount - y.amount);
        if (!list.length) return null;
        return (
          <div key={b}>
            <div className="section-label">{list.length} {bucketLabel(b, list.length)}</div>
            <div className="card flush">
              {list.map((r) => (
                <button className="row" key={r.id} onClick={() => onEdit(r)}>
                  <CatBadge cat={cat.get(r.categoryId)} />
                  <div className="grow"><div className="title">{r.name}</div><div className="sub">{formatFrequency(r.frequency)} · próximo {dayLabel(r.nextDate)}</div></div>
                  <div className={`amount ${r.amount > 0 ? 'pos' : ''}`}>{r.estimate ? '~ ' : ''}<Money c={r.amount} sign />{periodSuffix(r.frequency) && <span className="small faint">{periodSuffix(r.frequency)}</span>}</div>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {inactive.length > 0 && (
        <>
          <div className="section-label">Inactivos</div>
          <div className="card flush">
            {inactive.map((r) => (
              <button className="row" key={r.id} onClick={() => onEdit(r)} style={{ opacity: 0.6 }}>
                <CatBadge cat={cat.get(r.categoryId)} />
                <div className="grow"><div className="title">{r.name}</div><div className="sub">{formatFrequency(r.frequency)}</div></div>
                <div className="amount"><Money c={r.amount} sign /></div>
              </button>
            ))}
          </div>
        </>
      )}
      {data.recurring.length === 0 && <Empty emoji="🔁" title="Sin recurrentes">Usa “Detectar recurrentes” o agrega uno con ＋.</Empty>}
    </>
  );
}

function CalendarView({ onEdit }: { onEdit: (r: Rec) => void }) {
  const { data, today } = useStore();
  const { cat } = useLookups();
  const money = useMoney();
  const [month, setMonth] = useState(monthOf(today));
  const [sel, setSel] = useState<string | null>(null);
  const range = monthRange(month);
  // Días pasados: cargos reales vinculados. Hoy en adelante: ocurrencias proyectadas.
  const byDay = new Map<string, { r: Rec; date: string; amount: Cents }[]>();
  const push = (date: string, item: { r: Rec; date: string; amount: Cents }) => byDay.set(date, [...(byDay.get(date) ?? []), item]);
  const recById = new Map(data.recurring.map((r) => [r.id, r]));
  for (const t of data.transactions) {
    const r = t.recurringId ? recById.get(t.recurringId) : undefined;
    if (r && t.date >= range.gte && t.date < range.lt && t.date < today) push(t.date, { r, date: t.date, amount: t.amount });
  }
  const from = today > range.gte ? addDays(today, -1) : addDays(range.gte, -1);
  for (const r of data.recurring.filter((x) => x.active)) {
    for (const date of occurrencesBetween(r, from, addDays(range.lt, -1))) push(date, { r, date, amount: r.amount });
  }
  const first = parseISO(range.gte).getDay(); // 0 = domingo
  const lead = (first + 6) % 7; // semana empieza el lunes
  const dim = daysInMonth(month);
  const cells = [...Array(lead).fill(null), ...Array.from({ length: dim }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const selected = sel ? byDay.get(sel) ?? [] : [];
  return (
    <>
      <div className="month-switch">
        <button className="icon-btn" aria-label="Mes anterior" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
        <strong>{monthLabel(month)}</strong>
        <button className="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
      </div>
      <div className="cal">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <div className="dow" key={d}>{d}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const items = byDay.get(d) ?? [];
          const total = items.reduce((a, x) => a + x.amount, 0);
          return (
            <button key={d} className={`d${d === today ? ' today' : ''}${d === sel ? ' sel' : ''}`} onClick={() => setSel(d === sel ? null : d)}>
              {Number(d.slice(8))}
              {items.length > 0 && <span className="dot" style={{ background: total > 0 ? 'var(--pos)' : 'var(--accent)' }} />}
              {items.length > 0 && <span className="amt">{money(Math.abs(total), { compact: true, whole: true }).replace(/\s/g, '')}</span>}
            </button>
          );
        })}
      </div>
      {sel && (
        <div className="card flush" style={{ marginTop: 14 }}>
          {selected.length === 0 && <p className="muted small" style={{ padding: '8px 16px' }}>Sin cargos el {dayLabel(sel, today).toLowerCase()}.</p>}
          {selected.map(({ r, amount }, i) => (
            <button className="row" key={r.id + i} onClick={() => onEdit(r)}>
              <CatBadge cat={cat.get(r.categoryId)} />
              <div className="grow"><div className="title">{r.name}</div><div className="sub">{formatFrequency(r.frequency)}{sel < today ? ' · pagado' : ''}</div></div>
              <div className={`amount ${amount > 0 ? 'pos' : ''}`}><Money c={amount} sign /></div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const FREQS: Exclude<Frequency, null>[] = [52, 26, 24, 12, 6, 4, 2, 1];

function RecurringSheet({ value, onClose }: { value: Rec | null; onClose: () => void }) {
  const { data, today, actions } = useStore();
  const { cat } = useLookups();
  const [r, setR] = useState<Rec>(value ?? {
    id: uid(), name: '', amount: 0, frequency: 12, nextDate: today, categoryId: 'subscriptions', bucket: 'subscription',
    active: true, manual: true, estimate: false,
  });
  const [kind, setKind] = useState<'out' | 'in'>(r.amount > 0 ? 'in' : 'out');
  const [amount, setAmount] = useState<Cents | null>(r.amount ? Math.abs(r.amount) : null);
  const [picking, setPicking] = useState(false);
  const linked = value ? data.transactions.filter((t) => t.recurringId === value.id).slice(0, 12) : [];

  if (picking) {
    return <Sheet title="Categoría" onClose={() => setPicking(false)}><CategoryPicker value={r.categoryId} onPick={(id) => { setR({ ...r, categoryId: id }); setPicking(false); }} /></Sheet>;
  }
  const ok = r.name.trim() && amount && amount > 0;
  const save = () => {
    const signed = kind === 'out' ? -amount! : amount!;
    const bucket: RecurringBucket = kind === 'in' ? 'income' : r.bucket === 'income' ? 'subscription' : r.bucket;
    actions.upsertRecurring({ ...r, name: r.name.trim(), amount: signed, bucket });
    toast('Guardado'); onClose();
  };
  return (
    <Sheet title={value ? 'Recurrente' : 'Nuevo recurrente'} onClose={onClose}>
      <Segmented value={kind} onChange={setKind} options={[['out', 'Cargo'], ['in', 'Ingreso']]} />
      <MoneyInput big value={amount} onChange={setAmount} />
      <div style={{ height: 12 }} />
      <Field label="Nombre"><input className="input" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="Ej. Internet" /></Field>
      <div className="grid2">
        <Field label="Frecuencia">
          <select className="select" value={r.frequency ?? ''} onChange={(e) => setR({ ...r, frequency: (e.target.value ? Number(e.target.value) : null) as Frequency })}>
            {FREQS.map((f) => <option key={f} value={f}>{formatFrequency(f)}</option>)}
          </select>
        </Field>
        <Field label="Próximo cargo"><input type="date" className="input" value={r.nextDate} onChange={(e) => e.target.value && setR({ ...r, nextDate: e.target.value })} /></Field>
      </div>
      {kind === 'out' && (
        <Field label="Tipo">
          <Segmented<RecurringBucket> value={r.bucket === 'income' ? 'subscription' : r.bucket} onChange={(b) => setR({ ...r, bucket: b })}
            options={[['bill', 'Factura'], ['subscription', 'Suscripción'], ['transfer', 'Transferencia'], ['other', 'Otro']]} />
        </Field>
      )}
      <div className="card flush">
        <button className="row" onClick={() => setPicking(true)}>
          <CatBadge cat={cat.get(r.categoryId)} size={32} />
          <div className="grow"><div className="sub">Categoría</div><div className="title">{cat.get(r.categoryId)?.name}</div></div>
          <span className="chev">›</span>
        </button>
      </div>
      <div className="card">
        <Toggle label="Monto estimado" hint="El cargo varía de un periodo a otro" checked={r.estimate} onChange={(v) => setR({ ...r, estimate: v })} />
        <Toggle label="Activo" checked={r.active} onChange={(v) => setR({ ...r, active: v })} />
      </div>
      {linked.length > 0 && (
        <>
          <div className="section-label">Últimos cargos</div>
          <div className="card flush">
            {linked.map((t) => (
              <div className="row" key={t.id}>
                <div className="grow"><div className="title">{dayLabel(t.date, today)}</div><div className="sub">{t.name}</div></div>
                <div className="amount"><Money c={t.amount} sign /></div>
              </div>
            ))}
          </div>
        </>
      )}
      <button className="btn" disabled={!ok} onClick={save}>Guardar</button>
      {value && <button className="btn danger" onClick={() => { if (confirm('¿Eliminar este recurrente?')) { actions.deleteRecurring(value.id); onClose(); } }}>Eliminar</button>}
    </Sheet>
  );
}

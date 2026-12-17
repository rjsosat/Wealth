import { useState } from 'react';
import type { Account, AccountKind, AppData, Cents, Goal } from '../model';
import { uid } from '../model';
import { useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { RemoteAccountSheet } from './RemoteAccountSheet';
import { Card, Empty, Field, Header, Money, MoneyInput, Progress, Segmented, Sheet, Toggle, toast, useMoney } from '../ui/kit';
import { LineChart } from '../ui/charts';
import { canWithdraw, clampGoalTarget, goalProgress, isDebtKind, MAX_GOAL_TARGET, MIN_GOAL_TARGET, netWorth, suggestedMonthly } from '../logic/goals';
import { formatMoney } from '../lib/money';
import { estimatedYield, loanPlan, nextMonthDay, typeOf } from '../logic/accounts';
import { addDays, addMonthsClamped, dayLabel, shortDate } from '../lib/dates';

const KIND_LABEL: Record<AccountKind, string> = {
  checking: 'Cuenta corriente', savings: 'Ahorro', credit: 'Tarjeta de crédito', loan: 'Préstamo',
  investment: 'Inversión', property: 'Propiedad', cash: 'Efectivo', other: 'Otro',
};
const KIND_EMOJI: Record<AccountKind, string> = {
  checking: '🏦', savings: '🐖', credit: '💳', loan: '📄', investment: '📈', property: '🏡', cash: '💵', other: '📦',
};

export function NetWorth() {
  const { data, today, mode, ledger } = useStore();
  const nav = useNav();
  const [range, setRange] = useState<'3m' | '6m' | 'all'>('6m');
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const nw = netWorth(data.accounts);
  const since = range === '3m' ? addDays(today, -92) : range === '6m' ? addDays(today, -183) : '0000';
  const pts = data.snapshots.filter((s) => s.date >= since).map((s) => ({ x: s.date, v: s.assets - s.debts }));
  const first = pts[0]?.v ?? nw.net;
  const change = nw.net - first;

  return (
    <>
      <Header title="Patrimonio" onBack={nav.back} right={<button className="icon-btn filled" aria-label="Agregar cuenta" onClick={() => setEditing('new')}>＋</button>} />
      <Card>
        <div className="muted small">Patrimonio neto</div>
        <div className="big"><Money c={nw.net} whole /></div>
        <div className={`small ${change >= 0 ? 'pos' : 'neg'}`}>{change >= 0 ? '▲' : '▼'} <Money c={Math.abs(change)} whole /> en el periodo</div>
        <LineChart points={pts} height={130} />
        <Segmented value={range} onChange={setRange} options={[['3m', '3 meses'], ['6m', '6 meses'], ['all', 'Todo']]} />
        <div className="grid2">
          <div className="stat"><div className="label">Tienes</div><div className="value pos"><Money c={nw.assets} whole /></div></div>
          <div className="stat"><div className="label">Tarjetas</div><div className={`value ${nw.cards ? 'neg' : ''}`}><Money c={nw.cards} whole /></div></div>
          {nw.loans > 0 && <div className="stat"><div className="label">Préstamos</div><div className="value neg"><Money c={nw.loans} whole /></div></div>}
        </div>
      </Card>
      <AccountSections onEdit={setEditing} />
      {mode === 'remote' && data.accounts.some((a) => a.estimated) && <p className="small muted" style={{ textAlign: 'center' }}>Las cuentas con ~ son estimadas. Tócalas para escribir su saldo real.</p>}
      {data.accounts.length === 0 && <Empty emoji="🏦" title="Agrega tus cuentas">Registra saldos de cuentas, tarjetas, préstamos e inversiones.</Empty>}
      {editing && (ledger
        ? <RemoteAccountSheet ledger={ledger} value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
        : <AccountSheet value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />)}
    </>
  );
}

const SECTIONS: [string, AccountKind[]][] = [
  ['Tu dinero', ['checking', 'savings', 'cash']],
  ['Inversiones', ['investment']],
  ['Otros bienes', ['property', 'other']],
  ['Tarjetas de crédito', ['credit']],
  ['Préstamos', ['loan']],
];

function AccountSections({ onEdit }: { onEdit: (a: Account) => void }) {
  const { data, ledger } = useStore();
  const nav = useNav();
  // Las inversiones abren su página; el resto, su formulario.
  const open = (a: Account) => (ledger && a.kind === 'investment' ? nav.openInvestment(a.id) : onEdit(a));
  return <>{SECTIONS.map(([title, kinds]) => <AccountList key={title} title={title} list={data.accounts.filter((a) => kinds.includes(a.kind))} onEdit={open} />)}</>;
}

/** Lo más útil de cada tipo de cuenta, en una línea. */
function accountNote(a: Account, data: AppData, today: string): string {
  const notes = [typeOf(a).label];
  const cur = a.currency ?? data.settings.currency;
  const native = a.nativeBalance ?? a.balance;
  if (cur !== data.settings.currency) notes.push(formatMoney(native, cur));
  if (a.subtype === 'high_yield' && a.annualRate) notes.push(`${a.annualRate}% · +${formatMoney(estimatedYield(native, a.annualRate).month, cur)}/mes`);
  if (a.kind === 'credit' && a.creditLimit) notes.push(`usas ${Math.round((Math.max(0, -native) / a.creditLimit) * 100)}%`);
  if (a.kind === 'loan' && a.monthlyPayment && a.annualRate != null) {
    const months = loanPlan(-native, a.annualRate, a.monthlyPayment).months;
    if (months) notes.push(`${months} cuota${months === 1 ? '' : 's'} más`);
  }
  if (isDebtKind(a.kind) && a.paymentDay) notes.push(`paga el ${shortDate(nextMonthDay(a.paymentDay, today))}`);
  if (a.kind === 'investment' && a.balanceDate) notes.push(`al ${shortDate(a.balanceDate)}`);
  if (a.estimated) notes.push('estimado');
  if (!a.includeInNetWorth) notes.push('excluida');
  return notes.join(' · ');
}

function AccountList({ title, list, onEdit }: { title: string; list: Account[]; onEdit: (a: Account) => void }) {
  const { data, today } = useStore();
  if (!list.length) return null;
  const total = list.reduce((sum, a) => sum + (a.includeInNetWorth ? a.balance : 0), 0);
  return (
    <>
      <div className="section-label" style={{ display: 'flex', justifyContent: 'space-between' }}><span>{title}</span><span className="num"><Money c={total} whole /></span></div>
      <div className="card flush">
        {list.map((a) => (
          <button className="row" key={a.id} onClick={() => onEdit(a)} style={a.includeInNetWorth ? undefined : { opacity: 0.55 }}>
            <span className="badge" style={{ background: 'var(--surface-2)' }}>{typeOf(a).emoji}</span>
            <div className="grow"><div className="title">{a.name}</div><div className="sub" style={{ whiteSpace: 'normal' }}>{accountNote(a, data, today)}</div></div>
            <div className="amount">{a.estimated ? '~ ' : ''}<Money c={a.balance} /></div>
          </button>
        ))}
      </div>
    </>
  );
}

export function Accounts() {
  const nav = useNav();
  const { data, ledger } = useStore();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  return (
    <>
      <Header title="Cuentas" onBack={nav.back} right={<button className="icon-btn filled" aria-label="Agregar cuenta" onClick={() => setEditing('new')}>＋</button>} />
      <AccountSections onEdit={setEditing} />
      {data.accounts.length === 0 && <Empty emoji="🏦" title="Sin cuentas" />}
      {editing && (ledger
        ? <RemoteAccountSheet ledger={ledger} value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
        : <AccountSheet value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />)}
    </>
  );
}

function AccountSheet({ value, onClose }: { value: Account | null; onClose: () => void }) {
  const { actions } = useStore();
  const [a, setA] = useState<Account>(value ?? { id: uid(), name: '', kind: 'checking', balance: 0, includeInNetWorth: true });
  const [bal, setBal] = useState<Cents | null>(value ? Math.abs(value.balance) : null);
  const debt = isDebtKind(a.kind);
  return (
    <Sheet title={value ? 'Cuenta' : 'Nueva cuenta'} onClose={onClose}>
      <Field label="Nombre"><input className="input" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} placeholder="Ej. Cuenta nómina" /></Field>
      <Field label="Tipo">
        <select className="select" value={a.kind} onChange={(e) => setA({ ...a, kind: e.target.value as AccountKind })}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{KIND_EMOJI[k as AccountKind]} {l}</option>)}
        </select>
      </Field>
      <Field label={debt ? 'Saldo adeudado' : 'Saldo actual'}><MoneyInput big value={bal} onChange={setBal} /></Field>
      <div className="card"><Toggle label="Incluir en patrimonio" checked={a.includeInNetWorth} onChange={(v) => setA({ ...a, includeInNetWorth: v })} /></div>
      <button className="btn" disabled={!a.name.trim() || bal == null} onClick={() => {
        actions.upsertAccount({ ...a, name: a.name.trim(), balance: debt ? -Math.abs(bal!) : bal! });
        toast('Cuenta guardada'); onClose();
      }}>Guardar</button>
      {value && <button className="btn danger" onClick={() => { if (confirm('¿Eliminar esta cuenta? Sus movimientos se conservan.')) { actions.deleteAccount(value.id); onClose(); } }}>Eliminar</button>}
    </Sheet>
  );
}

export function Goals() {
  const { data, today } = useStore();
  const nav = useNav();
  const money = useMoney();
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const [moving, setMoving] = useState<{ goal: Goal; dir: 1 | -1 } | null>(null);
  return (
    <>
      <Header title="Metas" onBack={nav.back} right={<button className="icon-btn filled" aria-label="Nueva meta" onClick={() => setEditing('new')}>＋</button>} />
      {data.goals.length === 0 && <Empty emoji="🎯" title="Crea tu primera meta">Ahorra para un viaje, un fondo de emergencia o lo que quieras.</Empty>}
      {data.goals.map((g) => {
        const s = suggestedMonthly(g, today);
        const pr = goalProgress(g);
        return (
          <Card key={g.id}>
            <button style={{ all: 'unset', display: 'flex', gap: 12, alignItems: 'center', width: '100%', cursor: 'pointer' }} onClick={() => setEditing(g)}>
              <span className="badge" style={{ background: 'var(--accent-soft)', width: 48, height: 48, fontSize: 24 }}>{g.emoji}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{g.name}</div>
                <div className="small muted">{g.targetDate ? `Para el ${shortDate(g.targetDate)}` : 'Sin fecha'} · {Math.round(pr * 100)}%</div>
              </div>
              <span className="chev">›</span>
            </button>
            <div style={{ margin: '14px 0 6px' }}><Progress value={pr} /></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }} className="small">
              <span><strong><Money c={g.saved} whole /></strong> ahorrado</span>
              <span className="faint">Meta <Money c={g.target} whole /></span>
            </div>
            {s != null && s > 0 && <p className="small muted" style={{ marginBottom: 0 }}>Aporta {money(s, { whole: true })} al mes para llegar a tiempo.</p>}
            {pr >= 1 && <p className="small pos" style={{ marginBottom: 0 }}>🎉 ¡Meta alcanzada!</p>}
            <div className="btn-row" style={{ marginTop: 12 }}>
              <button className="btn secondary" onClick={() => setMoving({ goal: g, dir: -1 })} disabled={g.saved <= 0}>Retirar</button>
              <button className="btn" onClick={() => setMoving({ goal: g, dir: 1 })}>Aportar</button>
            </div>
          </Card>
        );
      })}
      {editing && <GoalSheet value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {moving && <MoveSheet goal={moving.goal} dir={moving.dir} onClose={() => setMoving(null)} />}
    </>
  );
}

const GOAL_EMOJI = ['🎯', '🛟', '✈️', '🏡', '🚗', '🎓', '💍', '👶', '💻', '🏖️', '🎸', '🐶'];

function GoalSheet({ value, onClose }: { value: Goal | null; onClose: () => void }) {
  const { today, actions } = useStore();
  const money = useMoney();
  const [g, setG] = useState<Goal>(value ?? { id: uid(), name: '', emoji: '🎯', target: 0, saved: 0, targetDate: addMonthsClamped(today, 12), contributions: [] });
  const [target, setTarget] = useState<Cents | null>(value?.target ?? null);
  const ok = g.name.trim() && target != null && target >= MIN_GOAL_TARGET && target <= MAX_GOAL_TARGET;
  return (
    <Sheet title={value ? 'Editar meta' : 'Nueva meta'} onClose={onClose}>
      <div className="chips" style={{ paddingTop: 0 }}>
        {GOAL_EMOJI.map((e) => <button key={e} className={`chip${g.emoji === e ? ' on' : ''}`} onClick={() => setG({ ...g, emoji: e })} style={{ fontSize: 20 }}>{e}</button>)}
      </div>
      <Field label="Nombre"><input className="input" value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} placeholder="Ej. Fondo de emergencia" /></Field>
      <Field label="Monto objetivo"><MoneyInput big value={target} onChange={setTarget} /></Field>
      {target != null && target > MAX_GOAL_TARGET && <p className="small neg">El máximo es {money(MAX_GOAL_TARGET, { whole: true })}.</p>}
      <Field label="Fecha objetivo"><input type="date" className="input" value={g.targetDate ?? ''} onChange={(e) => setG({ ...g, targetDate: e.target.value || undefined })} /></Field>
      <button className="btn" disabled={!ok} onClick={() => { actions.upsertGoal({ ...g, name: g.name.trim(), target: clampGoalTarget(target!) }); toast('Meta guardada'); onClose(); }}>Guardar</button>
      {value && (
        <>
          {value.contributions.length > 0 && (
            <>
              <div className="section-label">Movimientos</div>
              <div className="card flush">
                {[...value.contributions].reverse().slice(0, 10).map((c, i) => (
                  <div className="row" key={i}><div className="grow">{dayLabel(c.date, today)}</div><div className={`amount ${c.amount > 0 ? 'pos' : 'neg'}`}><Money c={c.amount} sign /></div></div>
                ))}
              </div>
            </>
          )}
          <button className="btn danger" onClick={() => { if (confirm('¿Eliminar esta meta?')) { actions.deleteGoal(value.id); onClose(); } }}>Eliminar meta</button>
        </>
      )}
    </Sheet>
  );
}

function MoveSheet({ goal, dir, onClose }: { goal: Goal; dir: 1 | -1; onClose: () => void }) {
  const { actions } = useStore();
  const [v, setV] = useState<Cents | null>(null);
  const ok = v != null && v > 0 && (dir === 1 || canWithdraw(goal, v));
  return (
    <Sheet title={dir === 1 ? `Aportar a ${goal.name}` : `Retirar de ${goal.name}`} onClose={onClose}>
      <MoneyInput big value={v} onChange={setV} />
      {dir === -1 && <p className="small muted" style={{ textAlign: 'center' }}>Disponible: <Money c={goal.saved} /></p>}
      <div style={{ height: 12 }} />
      <button className="btn" disabled={!ok} onClick={() => { actions.moveGoalMoney(goal.id, dir * v!); toast(dir === 1 ? 'Aporte registrado' : 'Retiro registrado'); onClose(); }}>
        {dir === 1 ? 'Aportar' : 'Retirar'}
      </button>
    </Sheet>
  );
}

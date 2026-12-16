import { useMemo, useState } from 'react';
import type { Budget as B, Cents } from '../model';
import { useLookups, useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { Card, CategoryPicker, Header, Money, MoneyInput, MonthSwitch, Progress, Sheet, toast, useMoney } from '../ui/kit';
import { averageIncome, budgetFor, budgetProgress, emptyBudget, suggestAmount, type BudgetLine } from '../logic/budget';
import { monthOf, shiftMonth } from '../lib/dates';

type Editing = { kind: 'income' | 'bills' | 'everythingElse' } | { kind: 'item'; categoryId: string } | { kind: 'add' } | null;

export function Budget() {
  const { data, today, actions } = useStore();
  const { cat } = useLookups();
  const nav = useNav();
  const money = useMoney();
  const [month, setMonth] = useState(monthOf(today));
  const [editing, setEditing] = useState<Editing>(null);
  const existing = budgetFor(data, month);
  const budget = existing ?? emptyBudget(month);
  const p = useMemo(() => budgetProgress(data, budget), [data, budget]);

  const save = (b: B) => actions.upsertBudget(b);

  const createFromHistory = () => {
    const prev = budgetFor(data, shiftMonth(month, -1));
    if (prev) { save({ ...prev, month }); toast('Copiado del mes anterior'); return; }
    const spendCats = data.categories.filter((c) => c.group === 'spending' && c.id !== 'uncategorized');
    const items = spendCats.map((c) => ({ categoryId: c.id, amount: suggestAmount(data, c.id, month) })).filter((i) => i.amount > 0);
    const billsCats = data.categories.filter((c) => c.group === 'bills');
    const bills = billsCats.reduce((a, c) => a + suggestAmount(data, c.id, month), 0);
    save({ month, income: averageIncome(data, month), bills, everythingElse: 0, items });
    toast('Presupuesto sugerido a partir de tus últimos 3 meses');
  };

  const line = (label: string, emoji: string, l: BudgetLine, onClick: () => void, key: string) => {
    const over = l.budgeted > 0 && l.spent > l.budgeted;
    return (
      <button className="row" key={key} onClick={onClick}>
        <span className="badge" style={{ background: 'var(--surface-2)' }}>{emoji}</span>
        <div className="grow">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span className="title">{label}</span>
            <span className="small num"><strong className={over ? 'neg' : ''}>{money(l.spent, { whole: true })}</strong> <span className="faint">/ {money(l.budgeted, { whole: true })}</span></span>
          </div>
          <div style={{ marginTop: 6 }}><Progress value={l.budgeted ? l.spent / l.budgeted : 0} over={over} /></div>
          <div className="small faint" style={{ marginTop: 4 }}>
            {l.budgeted === 0 ? 'Sin presupuesto' : over ? `${money(l.spent - l.budgeted, { whole: true })} por encima` : `Quedan ${money(l.budgeted - l.spent, { whole: true })}`}
          </div>
        </div>
      </button>
    );
  };

  return (
    <>
      <Header title="Presupuesto" onBack={nav.back} />
      <MonthSwitch month={month} onChange={setMonth} />
      {!existing ? (
        <Card>
          <p style={{ marginTop: 0 }}>Aún no hay presupuesto para este mes.</p>
          <button className="btn" onClick={createFromHistory}>Crear presupuesto sugerido</button>
          <button className="btn secondary" onClick={() => save(emptyBudget(month))}>Empezar en blanco</button>
        </Card>
      ) : (
        <>
          <Card>
            <div className="grid2">
              <button className="stat" style={{ background: 'none', border: 0, textAlign: 'left', padding: 0 }} onClick={() => setEditing({ kind: 'income' })}>
                <div className="label">Ingreso esperado ✎</div><div className="value pos"><Money c={budget.income} whole /></div>
                <div className="small faint">Real: <Money c={p.incomeActual} whole /></div>
              </button>
              <div className="stat">
                <div className="label">Ahorro planificado</div>
                <div className={`value ${p.savings < 0 ? 'neg' : ''}`}><Money c={p.savings} whole /></div>
                <div className="small faint">{p.savings < 0 ? 'Sobreplanificado' : budget.income ? `${Math.round((p.savings / budget.income) * 100)}% del ingreso` : '—'}</div>
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }} className="small">
                <span>Gastado <strong><Money c={p.spentTotal} whole /></strong></span>
                <span className="faint">Planificado <Money c={p.planned} whole /></span>
              </div>
              <div style={{ marginTop: 6 }}><Progress value={p.planned ? p.spentTotal / p.planned : 0} over={p.spentTotal > p.planned} /></div>
            </div>
          </Card>

          <Card flush>
            {line('Facturas y servicios', '🧾', p.bills, () => setEditing({ kind: 'bills' }), 'bills')}
          </Card>
          <div className="section-label">Categorías</div>
          <Card flush>
            {p.items.map((l) => {
              const c = cat.get(l.categoryId!);
              return line(c?.name ?? '—', c?.emoji ?? '❔', l, () => setEditing({ kind: 'item', categoryId: l.categoryId! }), l.categoryId!);
            })}
            {line('Todo lo demás', '🧺', p.everythingElse, () => setEditing({ kind: 'everythingElse' }), 'else')}
          </Card>
          <button className="btn secondary" onClick={() => setEditing({ kind: 'add' })}>＋ Agregar categoría</button>
        </>
      )}

      {editing?.kind === 'add' && (
        <Sheet title="Agregar categoría" onClose={() => setEditing(null)}>
          <CategoryPicker filter={(c) => c.group === 'spending' && !budget.items.some((i) => i.categoryId === c.id)}
            onPick={(id) => {
              save({ ...budget, items: [...budget.items, { categoryId: id, amount: suggestAmount(data, id, month) }] });
              setEditing({ kind: 'item', categoryId: id });
            }} />
        </Sheet>
      )}
      {editing && editing.kind !== 'add' && (
        <AmountSheet
          title={editing.kind === 'item' ? cat.get(editing.categoryId)?.name ?? '' : editing.kind === 'income' ? 'Ingreso esperado' : editing.kind === 'bills' ? 'Facturas y servicios' : 'Todo lo demás'}
          initial={editing.kind === 'item' ? budget.items.find((i) => i.categoryId === editing.categoryId)?.amount ?? 0 : budget[editing.kind]}
          hint={editing.kind === 'item' ? suggestAmount(data, editing.categoryId, month) : editing.kind === 'income' ? averageIncome(data, month) : null}
          hintLabel={editing.kind === 'income' ? 'Promedio de ingresos (3 meses)' : 'Promedio de gasto (3 meses)'}
          onClose={() => setEditing(null)}
          onRemove={editing.kind === 'item' ? () => { save({ ...budget, items: budget.items.filter((i) => i.categoryId !== editing.categoryId) }); setEditing(null); } : undefined}
          onSave={(v) => {
            if (editing.kind === 'item') save({ ...budget, items: budget.items.map((i) => (i.categoryId === editing.categoryId ? { ...i, amount: v } : i)) });
            else save({ ...budget, [editing.kind]: v });
            setEditing(null);
          }}
        />
      )}
      {existing && <div className="small faint" style={{ textAlign: 'center', marginTop: 16 }}>El ahorro planificado es lo que queda del ingreso después de todo lo presupuestado.</div>}
    </>
  );
}

function AmountSheet({ title, initial, hint, hintLabel, onSave, onClose, onRemove }: {
  title: string; initial: Cents; hint: Cents | null; hintLabel: string; onSave: (v: Cents) => void; onClose: () => void; onRemove?: () => void;
}) {
  const [v, setV] = useState<Cents | null>(initial);
  const money = useMoney();
  return (
    <Sheet title={title} onClose={onClose}>
      <MoneyInput big value={v} onChange={setV} />
      {hint != null && hint > 0 && (
        <button className="btn secondary" style={{ marginTop: 12 }} onClick={() => setV(hint)}>{hintLabel}: {money(hint, { whole: true })}</button>
      )}
      <div style={{ height: 12 }} />
      <button className="btn" disabled={v == null} onClick={() => onSave(v ?? 0)}>Guardar</button>
      {onRemove && <button className="btn danger" onClick={onRemove}>Quitar del presupuesto</button>}
    </Sheet>
  );
}

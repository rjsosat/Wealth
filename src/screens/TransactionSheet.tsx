import { useState } from 'react';
import type { Cents, IgnoreMode } from '../model';
import { uid } from '../model';
import { useLookups, useStore } from '../store/store';
import { CatBadge, CategoryPicker, Field, Money, MoneyInput, Segmented, Sheet, toast, useMoney } from '../ui/kit';
import { splitEvenly, splitIsValid } from '../logic/goals';
import { matchingTransactions } from '../logic/rules';
import { monthlyEquivalent } from '../logic/recurring';
import { dayLabel } from '../lib/dates';

type Mode = 'view' | 'category' | 'split' | 'rule';

export function TransactionSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, today, actions, mode: storeMode } = useStore();
  const { cat, acc, rec } = useLookups();
  const money = useMoney();
  const t = data.transactions.find((x) => x.id === id);
  const [mode, setMode] = useState<Mode>('view');
  const [pendingCat, setPendingCat] = useState<string | null>(null);
  const [parts, setParts] = useState<{ amount: Cents | null; categoryId: string }[]>([]);
  if (!t) return null;

  const c = cat.get(t.categoryId);
  const children = data.transactions.filter((x) => x.splitParentId === t.id);
  const r = t.recurringId ? rec.get(t.recurringId) : undefined;

  if (storeMode === 'remote') {
    const detail = (label: string, value: string) => (
      <div className="row"><div className="grow"><div className="sub">{label}</div><div className="title">{value}</div></div></div>
    );
    return (
      <Sheet title="Movimiento" onClose={onClose}>
        <div style={{ textAlign: 'center', margin: '8px 0 18px' }}>
          <CatBadge cat={c} size={56} />
          <div className={`big ${t.amount > 0 ? 'pos' : ''}`} style={{ marginTop: 10 }}><Money c={t.amount} sign /></div>
          {t.currency && t.originalAmount != null && (
            <div className="small muted">
              Original: {new Intl.NumberFormat('es-419', { style: 'currency', currency: t.currency }).format(t.originalAmount / 100)} · convertido a {data.settings.currency}
            </div>
          )}
          <div className="muted">{dayLabel(t.date, today)} · {acc.get(t.accountId)?.name ?? 'Sin cuenta'}</div>
        </div>
        <div className="card flush">
          {detail('Nombre', t.name)}
          {t.originalName !== t.name && detail('Texto del banco', t.originalName)}
          {detail('Categoría', `${c?.emoji ?? ''} ${c?.name ?? 'Sin categoría'}`)}
          {detail('Incluido en', t.ignored === 'everything' ? 'Oculto (no cuenta en totales)' : t.ignored === 'budget' ? 'Fuera del presupuesto' : 'Todo')}
          {r && detail('Recurrente', `${r.name} · ${money(monthlyEquivalent(r.amount, r.frequency), { whole: true })}/mes`)}
        </div>
        <p className="small faint" style={{ textAlign: 'center' }}>Solo lectura: los movimientos vienen de tu base de Supabase.</p>
      </Sheet>
    );
  }

  if (mode === 'category') {
    return (
      <Sheet title="Categoría" onClose={() => setMode('view')}>
        <CategoryPicker value={t.categoryId} onPick={(cid) => {
          actions.updateTransaction(t.id, { categoryId: cid });
          setPendingCat(cid);
          const similar = data.transactions.filter((x) => x.id !== t.id && x.originalName === t.originalName && x.categoryId !== cid).length;
          if (similar > 0) setMode('rule'); else { setMode('view'); toast('Categoría actualizada'); }
        }} />
      </Sheet>
    );
  }

  if (mode === 'rule' && pendingCat) {
    const rule = { id: uid(), priority: data.rules.length + 1, enabled: true, match: { nameIs: t.originalName }, actions: { categoryId: pendingCat } };
    const n = matchingTransactions(rule, data.transactions).filter((x) => x.id !== t.id).length;
    return (
      <Sheet title="¿Crear una regla?" onClose={() => { setMode('view'); toast('Categoría actualizada'); }}>
        <p>Hay <strong>{n}</strong> movimiento{n === 1 ? '' : 's'} más llamado{n === 1 ? '' : 's'} “{t.originalName}”.</p>
        <p className="muted">Una regla asignará <strong>{cat.get(pendingCat)?.name}</strong> a esos movimientos y a los futuros.</p>
        <button className="btn" onClick={() => {
          const changed = actions.applyRulesToAll(rule);
          toast(`Regla creada · ${changed} actualizado${changed === 1 ? '' : 's'}`);
          setMode('view');
        }}>Crear regla y aplicar</button>
        <button className="btn secondary" onClick={() => { setMode('view'); toast('Solo este movimiento'); }}>Solo este</button>
      </Sheet>
    );
  }

  if (mode === 'split') {
    const signed = parts.map((p) => (p.amount == null ? 0 : Math.sign(t.amount) * Math.abs(p.amount)));
    const sum = signed.reduce((a, b) => a + b, 0);
    const valid = splitIsValid(t.amount, signed);
    return (
      <Sheet title="Dividir" onClose={() => setMode('view')}>
        <p className="muted small">Total <Money c={t.amount} /> · asignado <Money c={sum} /> · resta <Money c={t.amount - sum} /></p>
        {parts.map((p, i) => (
          <div key={i} className="card" style={{ padding: 12 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <select className="select" value={p.categoryId} style={{ flex: 1 }}
                onChange={(e) => setParts(parts.map((x, j) => (j === i ? { ...x, categoryId: e.target.value } : x)))}>
                {data.categories.map((cc) => <option key={cc.id} value={cc.id}>{cc.emoji} {cc.name}</option>)}
              </select>
              <div style={{ width: 130 }}>
                <MoneyInput value={p.amount} onChange={(v) => setParts(parts.map((x, j) => (j === i ? { ...x, amount: v } : x)))} />
              </div>
            </div>
          </div>
        ))}
        <button className="btn secondary" onClick={() => setParts([...parts, { amount: null, categoryId: t.categoryId }])}>＋ Agregar parte</button>
        <button className="btn" disabled={!valid} onClick={() => {
          actions.splitTransaction(t.id, parts.map((p, i) => ({ amount: signed[i], categoryId: p.categoryId })));
          toast('Movimiento dividido'); onClose();
        }}>Dividir en {parts.length}</button>
      </Sheet>
    );
  }

  const setIgnored = (v: IgnoreMode) => actions.updateTransaction(t.id, { ignored: v });

  return (
    <Sheet title="Movimiento" onClose={onClose}>
      <div style={{ textAlign: 'center', margin: '8px 0 18px' }}>
        <CatBadge cat={c} size={56} />
        <div className={`big ${t.amount > 0 ? 'pos' : ''}`} style={{ marginTop: 10 }}><Money c={t.amount} sign /></div>
        <div className="muted">{dayLabel(t.date, today)} · {acc.get(t.accountId)?.name ?? 'Sin cuenta'}</div>
        {t.name !== t.originalName && <div className="small faint">Original: {t.originalName}</div>}
      </div>

      <Field label="Nombre">
        <input className="input" value={t.name} onChange={(e) => actions.updateTransaction(t.id, { name: e.target.value })} />
      </Field>

      <div className="card flush">
        <button className="row" onClick={() => setMode('category')}>
          <CatBadge cat={c} size={32} />
          <div className="grow"><div className="sub">Categoría</div><div className="title">{c?.name ?? 'Sin categoría'}</div></div>
          <span className="chev">›</span>
        </button>
        <label className="row">
          <div className="grow"><div className="sub">Fecha</div></div>
          <input type="date" className="input" style={{ width: 170, minHeight: 40 }} value={t.date}
            onChange={(e) => e.target.value && actions.updateTransaction(t.id, { date: e.target.value })} />
        </label>
        {r && (
          <div className="row">
            <span className="badge" style={{ background: 'var(--accent-soft)', width: 32, height: 32, fontSize: 16 }}>🔁</span>
            <div className="grow"><div className="sub">Recurrente</div><div className="title">{r.name}</div></div>
            <span className="small muted">{money(monthlyEquivalent(r.amount, r.frequency), { whole: true })}/mes</span>
          </div>
        )}
      </div>

      <Field label="Incluir en">
        <Segmented<IgnoreMode> value={t.ignored} onChange={setIgnored}
          options={[['none', 'Todo'], ['budget', 'Sin presupuesto'], ['everything', 'Ignorar']]} />
      </Field>

      <Field label="Nota">
        <textarea className="input" rows={2} value={t.note ?? ''} placeholder="Agrega una nota"
          onChange={(e) => actions.updateTransaction(t.id, { note: e.target.value })} />
      </Field>

      {children.length > 0 && (
        <>
          <div className="section-label">Dividido en</div>
          <div className="card flush">
            {children.map((ch) => (
              <div className="row" key={ch.id}>
                <CatBadge cat={cat.get(ch.categoryId)} size={32} />
                <div className="grow"><div className="title">{cat.get(ch.categoryId)?.name}</div></div>
                <div className="amount"><Money c={ch.amount} sign /></div>
              </div>
            ))}
          </div>
        </>
      )}

      {!t.splitParentId && children.length === 0 && (
        <button className="btn secondary" onClick={() => {
          const even = splitEvenly(Math.abs(t.amount), 2);
          setParts(even.map((a) => ({ amount: a, categoryId: t.categoryId })));
          setMode('split');
        }}>Dividir movimiento</button>
      )}
      <button className="btn danger" onClick={() => {
        if (confirm('¿Eliminar este movimiento?')) { actions.deleteTransaction(t.id); toast('Movimiento eliminado'); onClose(); }
      }}>Eliminar</button>
    </Sheet>
  );
}

export function AddTransactionSheet({ onClose }: { onClose: () => void }) {
  const { data, today, actions } = useStore();
  const { cat } = useLookups();
  const [kind, setKind] = useState<'out' | 'in'>('out');
  const [amount, setAmount] = useState<Cents | null>(null);
  const [name, setName] = useState('');
  const [date, setDate] = useState(today);
  const [categoryId, setCategoryId] = useState('uncategorized');
  const [accountId, setAccountId] = useState(data.accounts[0]?.id ?? '');
  const [picking, setPicking] = useState(false);

  if (picking) {
    return (
      <Sheet title="Categoría" onClose={() => setPicking(false)}>
        <CategoryPicker value={categoryId} onPick={(id) => { setCategoryId(id); setPicking(false); }} />
      </Sheet>
    );
  }

  const ok = amount != null && amount > 0 && name.trim().length > 0;
  return (
    <Sheet title="Nuevo movimiento" onClose={onClose}>
      <Segmented value={kind} onChange={(k) => { setKind(k); if (k === 'in' && categoryId === 'uncategorized') setCategoryId('other-income'); }}
        options={[['out', 'Gasto'], ['in', 'Ingreso']]} />
      <MoneyInput big value={amount} onChange={setAmount} />
      <div style={{ height: 12 }} />
      <Field label="Descripción"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Supermercado" /></Field>
      <div className="card flush">
        <button className="row" onClick={() => setPicking(true)}>
          <CatBadge cat={cat.get(categoryId)} size={32} />
          <div className="grow"><div className="sub">Categoría</div><div className="title">{cat.get(categoryId)?.name}</div></div>
          <span className="chev">›</span>
        </button>
      </div>
      <div className="grid2">
        <Field label="Fecha"><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value || today)} /></Field>
        <Field label="Cuenta">
          <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {data.accounts.length === 0 && <option value="">Sin cuenta</option>}
            {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
      </div>
      <button className="btn" disabled={!ok} onClick={() => {
        actions.addTransaction({ date, name: name.trim(), amount: kind === 'out' ? -amount! : amount!, accountId, categoryId });
        toast('Movimiento agregado'); onClose();
      }}>Guardar</button>
    </Sheet>
  );
}

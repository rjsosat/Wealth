import { useMemo, useState } from 'react';
import type { Cents } from '../model';
import { useLookups, useStore, type Ledger } from '../store/store';
import { CatBadge, CategoryPicker, Field, MoneyInput, Segmented, Sheet, Toggle, toast } from '../ui/kit';
import { exchange, isIncoming, isTransferType } from '../remote/ledger';
import { toLimaDate } from '../remote/mapping';
import { categorySuggester } from '../remote/review';
import { normalizeName } from '../logic/recurring';

type Kind = 'Expense' | 'Income' | 'Transfer';

/** Alta y edición de movimientos guardados en Supabase. `id` null = nuevo. */
export function LedgerSheet({ ledger, id, onClose, review }: {
  ledger: Ledger; id: string | null; onClose: () => void;
  /** Modo "por confirmar": guardar confirma y el siguiente ocupa su lugar. */
  review?: { count: number; onLater: () => void };
}) {
  const { data, today } = useStore();
  const { cat } = useLookups();
  const row = id ? ledger.rows.get(id) : undefined;
  const wasTransfer = !!row && isTransferType(row.type);
  const firstAccount = ledger.accounts[0]?.id ?? '';
  const suggest = useMemo(() => categorySuggester([...ledger.rows.values()], ledger.rules, ledger.categoryIds), [ledger]);
  const [hint] = useState(() => (review && row && !ledger.categoryIds.has(row.category_id ?? '') ? suggest(row) : null));

  const [kind, setKind] = useState<Kind>(!row ? 'Expense' : wasTransfer ? 'Transfer' : isIncoming(row.type) ? 'Income' : 'Expense');
  const [amount, setAmount] = useState<Cents | null>(row ? Math.round(Number(row.amount) * 100) : null);
  const [currency, setCurrency] = useState(row?.currency ?? data.settings.currency);
  const [title, setTitle] = useState(hint?.title ?? row?.title ?? '');
  const [accountId, setAccountId] = useState(row ? row.accountId : firstAccount);
  const [otherId, setOtherId] = useState('');
  const [received, setReceived] = useState<Cents | null>(null);
  const [date, setDate] = useState(row ? toLimaDate(row.date) : today);
  const [categoryId, setCategoryId] = useState(hint?.categoryId ?? (row?.category_id || 'uncategorized'));
  const [touchedCategory, setTouchedCategory] = useState(false);
  const [hidden, setHidden] = useState(row?.confirmation === 'Hidden');
  const [always, setAlways] = useState(false);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (id && !row) return null;

  const onTitle = (v: string) => {
    setTitle(v);
    if (row || touchedCategory) return;
    const s = suggest({ ...blank, type: kind, title: v });
    setCategoryId(s?.categoryId ?? 'uncategorized');
  };
  const pick = (c: string) => { setCategoryId(c); setTouchedCategory(true); setPicking(false); };

  if (picking) {
    return (
      <Sheet title="Categoría" onClose={() => setPicking(false)}>
        <CategoryPicker value={categoryId} onPick={pick} filter={(c) => c.group !== 'transfer' || c.id !== ledger.transferCategoryId} />
      </Sheet>
    );
  }

  const account = ledger.accounts.find((a) => a.id === accountId);
  const other = ledger.accounts.find((a) => a.id === otherId);
  // Al convertir un ingreso, la cuenta del movimiento es la que recibe.
  const incoming = !!row && isIncoming(row.type);
  const newTransfer = kind === 'Transfer' && !wasTransfer;
  const otherCurrency = other?.currency ?? currency;
  const otherAmount = otherCurrency === currency ? amount : received ?? (amount == null ? null : exchange(amount, currency, otherCurrency, data.settings));

  const ok = amount != null && amount > 0 && !!date
    && (newTransfer ? !!account && !!other && accountId !== otherId && !!otherAmount : title.trim().length > 0 && !!accountId);

  const rulePattern = (row?.title ?? title).trim();
  const canRule = kind !== 'Transfer' && touchedCategory && categoryId !== 'uncategorized' && rulePattern.length >= 4;

  const save = async () => {
    if (!ok) return;
    setBusy(true);
    let done: boolean;
    if (newTransfer) {
      const [from, to] = incoming ? [otherId, accountId] : [accountId, otherId];
      const own = { amount: amount!, currency };
      const far = { amount: otherAmount!, currency: otherCurrency };
      const input = {
        fromId: from, toId: to, date, categoryId: ledger.transferCategoryId,
        amount: incoming ? far.amount : own.amount, currency: incoming ? far.currency : own.currency,
        received: incoming ? own.amount : far.amount, receivedCurrency: incoming ? own.currency : far.currency,
      };
      done = row ? await ledger.convertToTransfer(row.id, incoming ? 'in' : 'out', input) : await ledger.transfer(input);
    } else {
      const input = {
        type: wasTransfer && kind === 'Transfer' ? (incoming ? 'Transfer In' as const : 'Transfer Out' as const) : kind as 'Expense' | 'Income',
        amount: amount!, currency, title: title.trim(), description: row?.description ?? null,
        categoryId: kind === 'Transfer' ? ledger.transferCategoryId : categoryId, accountId, date, hidden: kind === 'Transfer' ? undefined : hidden,
      };
      done = row ? await ledger.edit(row.id, input) : await ledger.create(input);
      if (done && always && canRule) {
        done = await ledger.addRule(rulePattern, title.trim(), categoryId);
        const same = [...ledger.rows.values()].filter((r) => r.id !== row?.id && r.confirmation === 'Pending' && normalizeName(r.title) === normalizeName(rulePattern));
        if (done && same.length) done = await ledger.categorize(same.map((r) => ({ id: r.id, categoryId, title: title.trim() })));
      }
    }
    setBusy(false);
    if (done) { toast(review ? (review.count > 1 ? `Confirmado · ${review.count - 1} por confirmar` : 'Todo confirmado') : row ? 'Cambios guardados' : 'Movimiento registrado'); if (!review) onClose(); }
  };

  const remove = async () => {
    if (!row || !confirm('¿Eliminar este movimiento?')) return;
    setBusy(true);
    const done = await ledger.remove([row.id]);
    setBusy(false);
    if (done) { if (!review) onClose(); toast('Movimiento eliminado', { label: 'Deshacer', run: () => void ledger.restore([row.id]) }); }
  };

  const c = cat.get(categoryId);
  const select = (value: string, set: (v: string) => void, exclude?: string) => (
    <select className="select" value={value} onChange={(e) => set(e.target.value)}>
      <option value="">Elegir…</option>
      {ledger.accounts.filter((a) => a.id !== exclude).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );

  return (
    <Sheet title={review ? 'Por confirmar' : row ? 'Movimiento' : 'Nuevo movimiento'} onClose={onClose} cross={!!review}>
      {review && (
        <div className="card" style={{ padding: '12px 16px' }}>
          <div className="small"><strong>{review.count} movimiento{review.count === 1 ? '' : 's'} por confirmar</strong>{review.count > 1 ? ', empezando por el más antiguo.' : '.'}</div>
          {row?.description && <div className="small muted" style={{ marginTop: 6, overflowWrap: 'anywhere' }}>Del banco: {row.description}</div>}
        </div>
      )}
      <Segmented<Kind> value={kind} onChange={setKind} options={[['Expense', 'Gasto'], ['Income', 'Ingreso'], ['Transfer', 'Transferencia']]} />
      <div style={{ display: 'flex', gap: 10 }}>
        <div style={{ flex: 1 }}><MoneyInput big value={amount} onChange={setAmount} /></div>
        <select className="select" aria-label="Moneda" style={{ width: 88 }} value={currency} disabled={!!row && newTransfer}
          onChange={(e) => setCurrency(e.target.value)}><option>PEN</option><option>USD</option></select>
      </div>
      <div style={{ height: 14 }} />

      {newTransfer ? (
        <>
          <Field label={incoming ? 'Hacia' : 'Desde'}>{select(accountId, setAccountId, otherId)}</Field>
          <Field label={incoming ? 'Desde' : 'Hacia'}>{select(otherId, (v) => { setOtherId(v); setReceived(null); }, accountId)}</Field>
          {other && otherCurrency !== currency && (
            <Field label={`${incoming ? 'Salió' : 'Llegó'} en ${otherCurrency}`}><MoneyInput value={otherAmount} onChange={setReceived} /></Field>
          )}
          <p className="small muted" style={{ margin: '0 4px 14px' }}>Baja una cuenta y sube la otra. No cuenta como gasto ni como ingreso.</p>
        </>
      ) : (
        <>
          <Field label="Nombre"><input className="input" value={title} placeholder="Ej. Plaza Vea" onChange={(e) => onTitle(e.target.value)} /></Field>
          {kind !== 'Transfer' && (
            <div className="card flush">
              <button className="row" onClick={() => setPicking(true)}>
                <CatBadge cat={c} size={32} />
                <div className="grow"><div className="sub">Categoría{(!row || hint) && !touchedCategory && categoryId !== 'uncategorized' ? ' · sugerida' : ''}</div><div className="title">{c?.name ?? 'Sin categoría'}</div></div>
                <span className="chev">›</span>
              </button>
            </div>
          )}
          <Field label="Cuenta">{select(accountId, setAccountId)}</Field>
        </>
      )}
      <Field label="Fecha"><input type="date" className="input" max={today} value={date} disabled={!!row && newTransfer} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>

      {row?.cardPayment && kind === 'Expense' && (
        <p className="small muted" style={{ margin: '0 4px 14px' }}>Es un pago de tarjeta: baja tu cuenta y baja la deuda de la tarjeta. No cuenta como gasto.</p>
      )}
      {!review && row?.description && <p className="small faint" style={{ margin: '0 4px 14px', overflowWrap: 'anywhere' }}>{row.description}</p>}

      {!newTransfer && (canRule || row) && kind !== 'Transfer' && (
        <div className="card">
          {canRule && <Toggle label={`Siempre para “${rulePattern}”`} hint="Crea una regla para los próximos movimientos" checked={always} onChange={setAlways} />}
          {row && <Toggle label="Ocultar" hint="No cuenta en gastos ni ingresos" checked={hidden} onChange={setHidden} />}
        </div>
      )}

      <button className="btn" disabled={!ok || busy} onClick={() => void save()}>{busy ? 'Guardando…' : review ? 'Confirmar' : 'Guardar'}</button>
      {review && <button className="btn secondary" disabled={busy} onClick={review.onLater}>Dejar para después</button>}
      {row && <button className="btn danger" disabled={busy} onClick={() => void remove()}>Eliminar</button>}
    </Sheet>
  );
}

const blank = {
  id: '', amount: 0, currency: 'PEN', title: '', description: null, category_id: null, payment_method: null, date: '', type: 'Expense',
  confirmation: 'Pending', accountId: '', cardPayment: false,
};

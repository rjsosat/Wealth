import { useMemo, useState } from 'react';
import type { Account } from '../model';
import { useLookups, useStore, type Ledger } from '../store/store';
import { useNav } from '../ui/nav';
import { Card, CatBadge, CategoryPicker, Empty, Header, Money, Segmented, Sheet, toast } from '../ui/kit';
import { categorySuggester, findDuplicates, findTransfers, needsCategory, type ReviewRow } from '../remote/review';
import { isIncoming } from '../remote/ledger';
import { toLimaDate } from '../remote/mapping';
import { dayLabel } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { RemoteAccountSheet } from './RemoteAccountSheet';

export function useReview(ledger: Ledger | null, accounts: Account[]) {
  return useMemo(() => {
    if (!ledger) return null;
    const rows = [...ledger.rows.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const suggest = categorySuggester(rows, ledger.rules, ledger.categoryIds);
    const pending = rows.filter((r) => needsCategory(r, ledger.categoryIds)).map((row) => ({ row, suggestion: suggest(row) }));
    const duplicates = findDuplicates(rows, ledger.dismissedPairs);
    const transfers = findTransfers(rows, ledger.dismissedPairs);
    const balances = accounts.filter((a) => a.estimated && a.includeInNetWorth);
    const orphans = rows.filter((r) => !r.accountId);
    return { pending, duplicates, transfers, balances, orphans, total: pending.length + duplicates.length + transfers.length + balances.length + orphans.length };
  }, [ledger, accounts]);
}

const timeLabel = (ts: string) => new Date(ts).toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Lima' });

type Tab = 'categories' | 'duplicates' | 'accounts';

export function Review() {
  const { data, today, ledger } = useStore();
  const { cat, acc } = useLookups();
  const nav = useNav();
  const review = useReview(ledger, data.accounts);
  const [tab, setTab] = useState<Tab>(() => (review?.balances.length || review?.orphans.length || review?.transfers.length ? 'accounts' : review?.pending.length ? 'categories' : 'duplicates'));
  const [picking, setPicking] = useState<ReviewRow | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  if (!ledger || !review) return <><Header title="Por revisar" onBack={nav.back} /><Empty emoji="✅" title="Nada por revisar" /></>;

  const run = async (fn: () => Promise<boolean>, message?: string) => {
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    if (ok && message) toast(message);
  };
  const ready = review.pending.filter((p) => p.suggestion);
  const accountsCount = review.balances.length + review.orphans.length + review.transfers.length;

  const line = (r: ReviewRow, time = false) => (
    <>
      <div className="grow">
        <div className="title">{r.title}</div>
        <div className="sub">{dayLabel(toLimaDate(r.date), today)}{time ? ` ${timeLabel(r.date)}` : ''} · {acc.get(r.accountId)?.name ?? 'Sin cuenta'}</div>
      </div>
      <div className={`amount ${isIncoming(r.type) ? 'pos' : ''}`}>{formatMoney(Math.round(Number(r.amount) * 100), r.currency)}</div>
    </>
  );
  const button = (label: string, onClick: () => void, kind = 'secondary') => (
    <button className={`btn ${kind}`} style={{ minHeight: 44, fontSize: 15 }} disabled={busy} onClick={onClick}>{label}</button>
  );

  return (
    <>
      <Header title="Por revisar" onBack={nav.back} />
      <Segmented<Tab> value={tab} onChange={setTab} options={[
        ['accounts', `Cuentas${accountsCount ? ` (${accountsCount})` : ''}`],
        ['categories', `Categorías${review.pending.length ? ` (${review.pending.length})` : ''}`],
        ['duplicates', `Duplicados${review.duplicates.length ? ` (${review.duplicates.length})` : ''}`],
      ]} />

      {tab === 'accounts' && (
        <>
          {accountsCount === 0 && <Empty emoji="✅" title="Tus cuentas están al día" />}
          {review.balances.length > 0 && (
            <Card title="Confirma tus saldos" flush>
              <p className="small muted" style={{ margin: '0 16px 8px' }}>Escribe el saldo que ves hoy en tu banco. Wealth lo actualiza solo desde ahí con cada movimiento.</p>
              {review.balances.map((a) => (
                <button className="row" key={a.id} onClick={() => setAccount(a)}>
                  <div className="grow"><div className="title">{a.name}</div><div className="sub">Estimado con tus movimientos</div></div>
                  <div className="amount faint">~ <Money c={a.balance} whole /></div><span className="chev">›</span>
                </button>
              ))}
            </Card>
          )}
          {review.orphans.length > 0 && (
            <Card title="Sin cuenta asignada" flush>
              {review.orphans.map((r) => <button className="row" key={r.id} onClick={() => nav.openTxn(r.id)}>{line(r)}<span className="chev">›</span></button>)}
            </Card>
          )}
          {review.transfers.map((t) => (
            <Card key={t.key} title="¿Transferencia entre tus cuentas?">
              <div className="row" style={{ padding: '6px 0' }}>{line(t.out)}</div>
              <div className="row" style={{ padding: '6px 0' }}>{line(t.in)}</div>
              <div className="btn-row" style={{ marginTop: 10 }}>
                {button('No', () => void run(() => ledger.dismissPair(t.key)))}
                {button('Sí, es transferencia', () => void run(() => ledger.markTransfer(t.out.id, t.in.id), 'Marcada como transferencia'), '')}
              </div>
            </Card>
          ))}
        </>
      )}

      {tab === 'categories' && (
        <>
          {review.pending.length === 0 && <Empty emoji="✅" title="Todo está clasificado" />}
          {ready.length > 0 && (
            <Card>
              <p style={{ margin: '0 0 12px' }}>{ready.length} de {review.pending.length} tienen una categoría sugerida, según tus reglas y lo que elegiste antes.</p>
              {button(busy ? 'Guardando…' : `Aceptar ${ready.length} sugerencia${ready.length === 1 ? '' : 's'}`, () => void run(
                () => ledger.categorize(ready.map((p) => ({ id: p.row.id, categoryId: p.suggestion!.categoryId, title: p.suggestion!.title }))), 'Categorías guardadas'), '')}
            </Card>
          )}
          {review.pending.length > 0 && (
            <div className="card flush">
              {[...ready, ...review.pending.filter((p) => !p.suggestion)].map(({ row, suggestion }) => {
                const c = suggestion ? cat.get(suggestion.categoryId) : undefined;
                return (
                  <button className="row" key={row.id} onClick={() => setPicking(row)}>
                    <CatBadge cat={c} />
                    <div className="grow">
                      <div className="title">{row.title}</div>
                      <div className="sub">{c ? `Sugerida: ${c.name}` : 'Elegir categoría'} · {dayLabel(toLimaDate(row.date), today)}</div>
                    </div>
                    <div className="amount">{formatMoney(Math.round(Number(row.amount) * 100), row.currency)}</div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === 'duplicates' && (
        <>
          {review.duplicates.length === 0 && <Empty emoji="✅" title="No hay duplicados sospechosos" />}
          {review.duplicates.length > 0 && <p className="small muted" style={{ margin: '0 4px 12px' }}>Misma cuenta, mismo monto y casi la misma hora. Revisa cada par: no se borra nada sin ti.</p>}
          {review.duplicates.map((d) => (
            <Card key={d.key} title={d.strong ? 'Probable duplicado' : 'Posible duplicado'}>
              {[d.keep, d.extra].map((r) => (
                <div key={r.id} style={{ marginBottom: 10 }}>
                  <button className="row" style={{ padding: '6px 0', minHeight: 44 }} onClick={() => nav.openTxn(r.id)}>{line(r, true)}</button>
                  {r.description && <div className="small faint" style={{ overflowWrap: 'anywhere' }}>{r.description}</div>}
                  <div style={{ marginTop: 8 }}>
                    {button('Eliminar este', () => void run(async () => {
                      const ok = await ledger.remove([r.id]);
                      if (ok) toast('Duplicado eliminado', { label: 'Deshacer', run: () => void ledger.restore([r.id]) });
                      return ok;
                    }))}
                  </div>
                </div>
              ))}
              {button('Son distintos, conservar ambos', () => void run(() => ledger.dismissPair(d.key)), '')}
            </Card>
          ))}
        </>
      )}

      {picking && (
        <Sheet title={picking.title} onClose={() => setPicking(null)} right={<button className="icon-btn" onClick={() => { nav.openTxn(picking.id); setPicking(null); }}>Editar</button>}>
          <CategoryPicker filter={(c) => c.id !== ledger.transferCategoryId} onPick={(categoryId) => {
            const id = picking.id;
            setPicking(null);
            void run(() => ledger.categorize([{ id, categoryId }]), 'Categoría guardada');
          }} />
        </Sheet>
      )}
      {account && <RemoteAccountSheet ledger={ledger} value={account} onClose={() => setAccount(null)} />}
    </>
  );
}

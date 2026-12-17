import { useMemo } from 'react';
import { useLookups, useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { useReview } from './Review';
import { Card, CatBadge, Header, Money, Progress, useMoney } from '../ui/kit';
import { useHiddenTotal } from '../ui/privacy';
import { LineChart, PaceChart } from '../ui/charts';
import { computePace, leftToSpend, PACE_LABEL } from '../logic/pace';
import { spendByCategory, spendTxns, topCategories } from '../logic/spending';
import { netWorth, goalProgress } from '../logic/goals';
import { occurrencesBetween } from '../logic/recurring';
import { addDays, dayLabel, monthLabel, monthOf, monthRange } from '../lib/dates';

export function Home() {
  const { data, today, ledger } = useStore();
  const review = useReview(ledger, data.accounts);
  const { cat } = useLookups();
  const nav = useNav();
  const money = useMoney();
  const month = monthOf(today);

  const pace = useMemo(() => computePace(data, month, today), [data, month, today]);
  const left = leftToSpend(pace, false);
  const top = useMemo(
    () => topCategories(spendByCategory(spendTxns(data, monthRange(month)), data.categories), 3),
    [data, month],
  );
  const upcoming = useMemo(() => {
    const until = addDays(today, 7);
    return data.recurring
      .filter((r) => r.active)
      .flatMap((r) => occurrencesBetween(r, addDays(today, -1), until).map((date) => ({ r, date })))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);
  }, [data.recurring, today]);
  const nw = netWorth(data.accounts);
  const next = data.recurring.filter((r) => r.active && r.amount < 0 && r.nextDate >= today).sort((a, b) => a.nextDate.localeCompare(b.nextDate))[0];
  const [hidden, toggleHidden] = useHiddenTotal();
  const estimated = data.accounts.filter((a) => a.estimated && a.includeInNetWorth).length;
  const history = data.snapshots.slice(-12).map((s) => ({ x: s.date, v: s.assets - s.debts }));

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';

  return (
    <>
      <Header title={greeting} right={<button className="icon-btn filled" aria-label="Agregar movimiento" onClick={nav.addTxn}>＋</button>} />
      <Card title="Lo que tienes a tu nombre" onOpen={() => nav.open('networth')} openLabel="Lo que tienes a tu nombre: ver cuentas" action={<button className="link" aria-pressed={hidden} onClick={toggleHidden}>{hidden ? 'Mostrar' : 'Ocultar'}</button>}>
        {hidden ? (
          <>
            <div className="big" aria-label="Total oculto">***</div>
            <div className="small muted">Tienes *** · Tarjetas ***</div>
          </>
        ) : (
          <>
            <div className="big">{estimated ? '~ ' : ''}<Money c={nw.net} whole /></div>
            <div className="small muted">Tienes <Money c={nw.assets} whole /> · Tarjetas <Money c={nw.cards} whole />{nw.loans > 0 && <> · Préstamos <Money c={nw.loans} whole /></>}</div>
            <LineChart points={history} height={70} />
            {estimated > 0 && <p className="small muted" style={{ margin: '8px 0 0' }}>Es un estimado: falta confirmar el saldo de {estimated} cuenta{estimated === 1 ? '' : 's'}.</p>}
          </>
        )}
      </Card>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="muted small">Gastado en {monthLabel(month, false)}</div>
            <div className="big"><Money c={pace.actual} whole /></div>
          </div>
          <span className={`pill ${pace.status}`}>{PACE_LABEL[pace.status]}</span>
        </div>
        <PaceChart pace={pace} />
        <div className="grid2" style={{ marginTop: 6 }}>
          <div className="stat">
            <div className="label">Proyección fin de mes</div>
            <div className="value"><Money c={pace.projected} whole /></div>
          </div>
          <div className="stat">
            <div className="label">{pace.limitLabel}</div>
            <div className="value">{pace.limit ? <Money c={pace.limit} whole /> : '—'}</div>
          </div>
        </div>
        {pace.limit > 0 && (
          <p className="small muted" style={{ margin: '12px 0 0' }}>
            {left.kind === 'left'
              ? <>Te quedan <strong>{money(left.remaining, { whole: true })}</strong>{left.perDay != null && <> · {money(left.perDay, { whole: true })} por día</>}.</>
              : <>Vas <strong className="neg">{money(-left.remaining, { whole: true })}</strong> por encima del límite.</>}
            {' '}
            {pace.projected > pace.limit
              ? <>Al ritmo actual cerrarías {money(pace.projected - pace.limit, { whole: true })} por encima.</>
              : <>Al ritmo actual te sobrarían {money(pace.limit - pace.projected, { whole: true })}.</>}
          </p>
        )}
        {!pace.limit && (
          <button className="btn secondary" style={{ marginTop: 12 }} onClick={() => nav.open('budget')}>Crear un presupuesto</button>
        )}
      </Card>

      {review && review.total > 0 && (
        <Card>
          <button className="row" style={{ padding: 0, minHeight: 0 }} onClick={() => nav.open('review')}>
            <span className="badge" style={{ background: 'color-mix(in srgb, var(--warn) 18%, transparent)' }}>📝</span>
            <div className="grow"><div className="title">{review.total} por revisar</div>
              <div className="sub">{[review.balances.length && `${review.balances.length} saldo${review.balances.length === 1 ? '' : 's'}`, review.pending.length && `${review.pending.length} categoría${review.pending.length === 1 ? '' : 's'}`, review.duplicates.length && `${review.duplicates.length} duplicado${review.duplicates.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</div></div>
            <span className="chev">›</span>
          </button>
        </Card>
      )}

      <Card title="Dónde se va tu dinero" flush action={<button className="link" onClick={() => nav.setTab('spending')}>Detalle</button>}>
        {top.length === 0 && <p className="muted small" style={{ padding: '0 16px 8px' }}>Aún no hay gastos este mes.</p>}
        {top.map((t) => (
          <button className="row" key={t.category.id} onClick={() => nav.showTransactions({ categoryId: t.category.id, month })}>
            <CatBadge cat={t.category} />
            <div className="grow"><div className="title">{t.category.name}</div><div className="sub">{t.pct}% del gasto · {t.count} mov.</div></div>
            <div className="amount"><Money c={t.amount} /></div>
          </button>
        ))}
      </Card>

      {data.goals.length > 0 && (
        <Card title="Metas" flush action={<button className="link" onClick={() => nav.open('goals')}>Ver</button>}>
          {data.goals.slice(0, 3).map((g) => (
            <button className="row" key={g.id} onClick={() => nav.open('goals')}>
              <span className="badge" style={{ background: 'var(--accent-soft)' }}>{g.emoji}</span>
              <div className="grow">
                <div className="title">{g.name}</div>
                <Progress value={goalProgress(g)} />
              </div>
              <div className="amount small"><Money c={g.saved} whole /><div className="faint">de <Money c={g.target} whole /></div></div>
            </button>
          ))}
        </Card>
      )}

      <Card title="Próximos 7 días" flush action={<button className="link" onClick={() => nav.setTab('recurring')}>Ver todo</button>}>
        {upcoming.length === 0 && <p className="muted small" style={{ padding: '0 16px 8px' }}>Nada por pagar esta semana.{next && <> Lo próximo: <strong>{next.name}</strong>, {dayLabel(next.nextDate, today)}, {money(Math.abs(next.amount))}.</>}</p>}
        {upcoming.map(({ r, date }) => (
          <div className="row" key={`${r.id}${date}`}>
            <CatBadge cat={cat.get(r.categoryId)} />
            <div className="grow"><div className="title">{r.name}</div><div className="sub">{dayLabel(date, today)}</div></div>
            <div className={`amount ${r.amount > 0 ? 'pos' : ''}`}>{r.estimate ? '~ ' : ''}<Money c={r.amount} sign /></div>
          </div>
        ))}
      </Card>
    </>
  );
}

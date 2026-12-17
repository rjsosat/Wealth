import { useState } from 'react';
import { useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { Card, Empty, Header, Money, Progress, Segmented } from '../ui/kit';
import { ValueChart } from '../ui/ValueChart';
import { RemoteAccountSheet } from './RemoteAccountSheet';
import { formatMoney } from '../lib/money';
import { dayLabel, shortDate } from '../lib/dates';
import { dayChange, openGain, performance, rangeStart, type InvestRange } from '../logic/investments';

const RANGES: [InvestRange, string][] = [['1W', '1S'], ['1M', '1M'], ['3M', '3M'], ['1Y', '1A'], ['ALL', 'Todo']];

export function InvestmentPage() {
  const { data, today, ledger } = useStore();
  const nav = useNav();
  const [range, setRange] = useState<InvestRange>('1M');
  const [scrub, setScrub] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const account = data.accounts.find((a) => a.id === nav.investmentId);
  if (!account) return <><Header title="Inversión" onBack={nav.back} /><Empty emoji="📈" title="Esta cuenta ya no existe" /></>;

  const inv = data.investments?.[account.id];
  const currency = account.currency ?? data.settings.currency;
  const money = (v: number) => formatMoney(Math.round(v * 100), currency);
  const delta = (gain: number, pct: number) => {
    const flat = Math.abs(gain) < 0.005;
    return (
      <span className={flat ? 'muted' : gain > 0 ? 'pos' : 'neg'}>
        {flat ? '' : gain > 0 ? '▲ ' : '▼ '}{money(Math.abs(gain))} ({gain < 0 && !flat ? '−' : ''}{Math.abs(pct * 100).toFixed(2)}%)
      </span>
    );
  };
  const header = <Header title={account.name} onBack={nav.back} right={<button className="icon-btn" onClick={() => setEditing(true)}>Editar</button>} />;
  const sheet = editing && ledger && <RemoteAccountSheet ledger={ledger} value={account} onClose={() => setEditing(false)} />;

  if (!inv?.days.length) {
    return (
      <>
        {header}
        <Card><div className="muted small">Valor</div><div className="big">{formatMoney(account.nativeBalance ?? account.balance, currency)}</div></Card>
        <Empty emoji="📈" title="Todavía no hay historial">Aparecerá cuando se guarde el valor diario de esta cuenta.</Empty>
        {sheet}
      </>
    );
  }

  const perf = performance(inv.days, rangeStart(range, today));
  const last = inv.days[inv.days.length - 1];
  const at = scrub == null ? last : perf.points[Math.min(scrub, perf.points.length - 1)];
  const partial = scrub == null ? perf : performance(perf.points.slice(0, scrub + 1), '0000-00-00');
  const day = dayChange(inv.days);
  const open = openGain(inv.holdings);
  const total = inv.holdings.reduce((a, h) => a + h.value, 0) + (last.cash ?? 0);

  return (
    <>
      {header}
      <Card>
        <div className="muted small">{scrub == null ? `Valor al ${shortDate(last.date)}` : dayLabel(at.date, today)}</div>
        <div className="big num">{money(at.value)}</div>
        <div className="small num" aria-live="polite">{delta(partial.gain, partial.pct)} <span className="faint">{scrub == null ? 'en el periodo' : 'hasta ese día'}</span></div>
        <ValueChart points={perf.points} positive={perf.gain >= 0} selected={scrub} onSelect={setScrub} format={money} />
        <Segmented<InvestRange> value={range} onChange={(r) => { setRange(r); setScrub(null); }} options={RANGES} />
        {perf.flow !== 0 && <p className="small muted" style={{ margin: 0 }}>{perf.flow > 0 ? `Aportaste ${money(perf.flow)}` : `Retiraste ${money(-perf.flow)}`} en este periodo. No se cuenta como {perf.flow > 0 ? 'ganancia' : 'pérdida'}.</p>}
        {perf.points[0].date > rangeStart(range, today) && range !== 'ALL' && <p className="small faint" style={{ margin: '6px 0 0' }}>Hay datos desde el {shortDate(perf.points[0].date)}.</p>}
      </Card>

      <Card>
        <div className="grid2">
          {day && <div className="stat"><div className="label">{day.date === today ? 'Hoy' : `El ${shortDate(day.date)}`}</div><div className="num" style={{ fontWeight: 700 }}>{delta(day.gain, day.pct)}</div></div>}
          {open && <div className="stat"><div className="label">Desde que compraste</div><div className="num" style={{ fontWeight: 700 }}>{delta(open.gain, open.pct)}</div></div>}
          {last.cash != null && <div className="stat"><div className="label">Efectivo disponible</div><div className="value">{money(last.cash)}</div></div>}
          {currency !== data.settings.currency && <div className="stat"><div className="label">En soles</div><div className="value"><Money c={account.balance} /></div></div>}
        </div>
      </Card>

      {inv.holdings.length > 0 && (
        <>
          <div className="section-label">Lo que tienes{inv.holdingsDate && inv.holdingsDate !== last.date ? ` · al ${shortDate(inv.holdingsDate)}` : ''}</div>
          <div className="card flush">
            {inv.holdings.map((h) => (
              <div className="row" key={h.symbol} style={{ display: 'block', paddingTop: 12, paddingBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ minWidth: 0 }}><div className="title">{h.symbol}</div><div className="sub">{h.name}</div></div>
                  <div className="num" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><div style={{ fontWeight: 600 }}>{money(h.value)}</div><div className="small">{h.cost != null && h.cost > 0 ? delta(h.value - h.cost, h.value / h.cost - 1) : '—'}</div></div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                  <div style={{ flex: 1 }}><Progress value={total > 0 ? h.value / total : 0} /></div>
                  <span className="small num muted" style={{ width: 40, textAlign: 'right' }}>{total > 0 ? Math.round((h.value / total) * 100) : 0}%</span>
                </div>
                <div className="small faint num" style={{ marginTop: 4 }}>{h.quantity.toLocaleString('es-PE', { maximumFractionDigits: 4 })} unid.{h.price != null ? ` a ${money(h.price)}` : ''}</div>
              </div>
            ))}
            {last.cash != null && last.cash > 0 && (
              <div className="row" style={{ display: 'flex' }}><div className="grow"><div className="title">Efectivo</div></div><div className="num" style={{ fontWeight: 600 }}>{money(last.cash)}</div><span className="small num muted" style={{ width: 40, textAlign: 'right' }}>{total > 0 ? Math.round((last.cash / total) * 100) : 0}%</span></div>
            )}
          </div>
        </>
      )}
      {sheet}
    </>
  );
}

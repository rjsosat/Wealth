import { useState } from 'react';
import type { Account, Cents } from '../model';
import { useStore, type Ledger } from '../store/store';
import { Field, MoneyInput, Progress, Sheet, Toggle, toast } from '../ui/kit';
import { formatMoney } from '../lib/money';
import { dayLabel } from '../lib/dates';
import { isDebtKind } from '../logic/goals';
import { ACCOUNT_TYPES, estimatedYield, loanPlan, nextMonthDay, typeOf } from '../logic/accounts';

const toNumber = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n >= 0 ? n : undefined;
};
const toDay = (s: string): number | undefined => {
  const n = toNumber(s);
  return n && Number.isInteger(n) && n <= 31 ? n : undefined;
};

/** Crea una cuenta o edita su tipo, saldo real y datos propios. `value` null = nueva. */
export function RemoteAccountSheet({ ledger, value, onClose }: { ledger: Ledger; value: Account | null; onClose: () => void }) {
  const { data, today } = useStore();
  const current = ledger.accounts.find((a) => a.id === value?.id);
  const tracked = !!value && !!data.investments?.[value.id]?.days.length;
  const [name, setName] = useState(value?.name ?? '');
  const [typeId, setTypeId] = useState(value ? typeOf(value).id : 'savings');
  const [currency, setCurrency] = useState(value?.currency ?? 'PEN');
  const [include, setInclude] = useState(value?.includeInNetWorth ?? true);
  // El saldo se escribe en positivo; en deudas significa "lo que debes".
  const shown = value?.nativeBalance ?? 0;
  const [balance, setBalance] = useState<Cents | null>(value && !value.estimated ? (isDebtKind(value.kind) ? -shown : shown) : null);
  const [touched, setTouched] = useState(false);
  const [rate, setRate] = useState(value?.annualRate?.toString() ?? '');
  const [limit, setLimit] = useState<Cents | null>(value?.creditLimit ?? null);
  const [closing, setClosing] = useState(value?.closingDay?.toString() ?? '');
  const [payment, setPayment] = useState(value?.paymentDay?.toString() ?? '');
  const [monthly, setMonthly] = useState<Cents | null>(value?.monthlyPayment ?? null);
  const [busy, setBusy] = useState(false);

  const type = ACCOUNT_TYPES.find((t) => t.id === typeId)!;
  const debt = isDebtKind(type.kind);
  const card = type.kind === 'credit';
  const loan = type.kind === 'loan';
  const yields = type.subtype === 'high_yield';
  const tea = toNumber(rate);
  const money = (c: Cents) => formatMoney(c, currency);

  const changeType = (id: string) => {
    const next = ACCOUNT_TYPES.find((t) => t.id === id)!;
    // De activo a deuda (o al revés) cambia el signo: el saldo debe guardarse otra vez.
    if (value && isDebtKind(next.kind) !== isDebtKind(type.kind)) setTouched(true);
    setTypeId(id);
  };

  const save = async () => {
    setBusy(true);
    const ok = await ledger.saveAccount({
      id: value?.id, name: name.trim(), kind: type.kind, currency, include, aliases: current?.aliases ?? [],
      details: {
        subtype: type.subtype,
        annualRate: yields || loan ? tea : undefined,
        creditLimit: card ? limit ?? undefined : undefined,
        closingDay: card ? toDay(closing) : undefined,
        paymentDay: card || loan ? toDay(payment) : undefined,
        monthlyPayment: loan ? monthly ?? undefined : undefined,
      },
      balance: touched && !tracked && balance != null ? (debt ? -balance : balance) : null,
    });
    setBusy(false);
    if (ok) { toast(value ? 'Cuenta actualizada' : 'Cuenta agregada'); onClose(); }
  };

  const base = balance ?? (value ? Math.abs(shown) : 0);
  const plan = loan && monthly && tea != null && base > 0 ? loanPlan(base, tea, monthly) : null;
  const earn = yields && tea && base > 0 ? estimatedYield(base, tea) : null;
  const dayInput = (v: string, set: (s: string) => void, label: string) => (
    <Field label={label}><input className="input" inputMode="numeric" maxLength={2} placeholder="1–31" value={v} onChange={(e) => set(e.target.value.replace(/\D/g, ''))} /></Field>
  );

  return (
    <Sheet title={value ? value.name : 'Nueva cuenta'} onClose={onClose}>
      {!value && <Field label="Nombre"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Ahorro Interbank" /></Field>}
      <Field label="Tipo de cuenta">
        <select className="select" value={typeId} onChange={(e) => changeType(e.target.value)}>
          {ACCOUNT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.emoji} {t.label}</option>)}
        </select>
      </Field>
      <Field label="Moneda">
        <select className="select" value={currency} onChange={(e) => { setCurrency(e.target.value); setTouched(true); }}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select>
      </Field>

      {tracked ? (
        <p className="small muted" style={{ margin: '0 4px 14px' }}>El valor de esta cuenta viene de tu bróker, así que no hace falta escribirlo.</p>
      ) : (
        <>
          <Field label={debt ? 'Cuánto debes hoy' : 'Saldo real de hoy'}>
            <MoneyInput big allowNegative value={balance} onChange={(v) => { setBalance(v); setTouched(true); }} />
          </Field>
          <p className="small muted" style={{ margin: '0 4px 14px' }}>
            {card ? 'Usa la deuda total de la tarjeta, no solo el pago del mes.' : loan ? 'Usa el capital pendiente que muestra tu banco.' : 'Cópialo de la app de tu banco.'} Desde ahora cada movimiento lo actualiza solo.
          </p>
        </>
      )}

      {(yields || loan) && (
        <Field label="Tasa anual (TEA, %)"><input className="input" inputMode="decimal" placeholder="Ej. 7.5" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
      )}
      {earn && (
        <div className="card"><div className="grid2">
          <div className="stat"><div className="label">Ganarías al mes</div><div className="value pos">{money(earn.month)}</div></div>
          <div className="stat"><div className="label">En un año</div><div className="value pos">{money(earn.year)}</div></div>
        </div><p className="small faint" style={{ margin: '8px 0 0' }}>Estimado si el saldo y la tasa no cambian. No se suma a tu saldo.</p></div>
      )}

      {card && (
        <>
          <Field label="Línea de crédito"><MoneyInput value={limit} onChange={setLimit} placeholder="Opcional" /></Field>
          <div className="grid2">{dayInput(closing, setClosing, 'Día de cierre')}{dayInput(payment, setPayment, 'Último día de pago')}</div>
          {limit ? (
            <div className="card">
              <div className="small" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <span>Usas el {Math.round((Math.max(0, base) / limit) * 100)}%</span><span className="muted">Disponible {money(Math.max(0, limit - base))}</span>
              </div>
              <Progress value={Math.max(0, base) / limit} over={base > limit} />
            </div>
          ) : null}
          {toDay(payment) && <p className="small muted" style={{ margin: '0 4px 14px' }}>Próximo pago: {dayLabel(nextMonthDay(toDay(payment)!, today), today)}</p>}
        </>
      )}

      {loan && (
        <>
          <div className="grid2">
            <Field label="Cuota mensual"><MoneyInput value={monthly} onChange={setMonthly} /></Field>
            {dayInput(payment, setPayment, 'Día de pago')}
          </div>
          {plan && (plan.months == null
            ? <p className="small neg" style={{ margin: '0 4px 14px' }}>Con esa cuota no alcanza a cubrir los intereses del mes ({money(plan.interestMonth)}). Revisa la tasa o la cuota.</p>
            : (
              <div className="card"><div className="grid2">
                <div className="stat"><div className="label">Te faltan</div><div className="value">{plan.months} cuota{plan.months === 1 ? '' : 's'}</div></div>
                <div className="stat"><div className="label">Intereses por pagar</div><div className="value">{money(plan.interestLeft ?? 0)}</div></div>
              </div><p className="small faint" style={{ margin: '8px 0 0' }}>Estimado, sin seguros ni comisiones.</p></div>
            ))}
        </>
      )}

      <div className="card"><Toggle label="Incluir en mi patrimonio" checked={include} onChange={setInclude} /></div>
      <button className="btn" disabled={busy || !name.trim() || (!value && balance == null) || (touched && balance == null && !tracked)} onClick={() => void save()}>{busy ? 'Guardando…' : 'Guardar'}</button>
    </Sheet>
  );
}

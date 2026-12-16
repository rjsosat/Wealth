import { useState } from 'react';
import type { Account, AccountKind, Cents } from '../model';
import type { Ledger } from '../store/store';
import { Field, MoneyInput, Sheet, Toggle, toast } from '../ui/kit';
import { isDebtKind } from '../logic/goals';

const KINDS: [AccountKind, string][] = [
  ['checking', 'Cuenta corriente'], ['savings', 'Ahorro'], ['cash', 'Efectivo'], ['investment', 'Inversión'],
  ['property', 'Propiedad'], ['credit', 'Tarjeta de crédito'], ['loan', 'Préstamo'], ['other', 'Otro'],
];

/** Confirma el saldo real de una cuenta o agrega una nueva. `value` null = nueva. */
export function RemoteAccountSheet({ ledger, value, onClose }: { ledger: Ledger; value: Account | null; onClose: () => void }) {
  const current = ledger.accounts.find((a) => a.id === value?.id);
  const [name, setName] = useState(value?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(value?.kind ?? 'savings');
  const [currency, setCurrency] = useState(value?.currency ?? 'PEN');
  const [include, setInclude] = useState(value?.includeInNetWorth ?? true);
  // El saldo se escribe en positivo; en deudas significa "lo que debes".
  const shown = value?.nativeBalance ?? 0;
  const [balance, setBalance] = useState<Cents | null>(value && !value.estimated ? (isDebtKind(value.kind) ? -shown : shown) : null);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const debt = isDebtKind(kind);

  const save = async () => {
    setBusy(true);
    const ok = await ledger.saveAccount({
      id: value?.id, name: name.trim(), kind, currency, include,
      aliases: (current?.aliases ?? []),
      balance: touched && balance != null ? (debt ? -balance : balance) : null,
    });
    setBusy(false);
    if (ok) { toast(value ? 'Cuenta actualizada' : 'Cuenta agregada'); onClose(); }
  };

  return (
    <Sheet title={value ? value.name : 'Nueva cuenta'} onClose={onClose}>
      {!value && (
        <>
          <Field label="Nombre"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Inversiones" /></Field>
          <Field label="Tipo">
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
              {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
        </>
      )}
      <Field label="Moneda">
        <select className="select" value={currency} onChange={(e) => { setCurrency(e.target.value); setTouched(true); }}><option value="PEN">Soles (PEN)</option><option value="USD">Dólares (USD)</option></select>
      </Field>
      <Field label={debt ? 'Cuánto debes hoy' : 'Saldo real de hoy'}>
        <MoneyInput big allowNegative value={balance} onChange={(v) => { setBalance(v); setTouched(true); }} />
      </Field>
      <p className="small muted" style={{ margin: '0 4px 14px' }}>
        {debt ? 'Usa la deuda total de la tarjeta, no solo el pago del mes.' : 'Cópialo de la app de tu banco.'} Desde ahora cada movimiento lo actualiza solo.
      </p>
      <div className="card"><Toggle label="Incluir en mi patrimonio" checked={include} onChange={setInclude} /></div>
      <button className="btn" disabled={busy || !name.trim() || (!value && balance == null)} onClick={() => void save()}>{busy ? 'Guardando…' : 'Guardar'}</button>
      {value && <p className="small faint" style={{ textAlign: 'center' }}>Guardar un saldo no cambia tus movimientos.</p>}
    </Sheet>
  );
}

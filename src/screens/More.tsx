import { useRef, useState, type ReactNode } from 'react';
import type { AppData, SpendLimitMode } from '../model';
import { useStore } from '../store/store';
import { useNav, type Page } from '../ui/nav';
import { useHiddenTotal } from '../ui/privacy';
import { useReview } from './Review';
import { Card, Field, Header, Money, MoneyInput, Segmented, toast } from '../ui/kit';
import { netWorth } from '../logic/goals';
import { budgetFor, savingsTarget } from '../logic/budget';
import { monthOf } from '../lib/dates';

export function More() {
  const { data, today, mode, remote, ledger } = useStore();
  const review = useReview(ledger, data.accounts);
  const [hidden] = useHiddenTotal();
  const nav = useNav();
  const b = budgetFor(data, monthOf(today));
  const items: { page: Page; emoji: string; title: string; sub: ReactNode }[] = [
    ...(review ? [{ page: 'review' as const, emoji: '📝', title: 'Por revisar', sub: review.total ? `${review.total} pendientes` : 'Todo al día' }] : []),
    { page: 'budget', emoji: '📊', title: 'Presupuesto', sub: b ? <>Ahorro planificado <Money c={savingsTarget(b)} whole /></> : 'Sin presupuesto este mes' },
    { page: 'networth', emoji: '📈', title: 'Patrimonio', sub: hidden ? '***' : <Money c={netWorth(data.accounts).net} whole /> },
    { page: 'goals', emoji: '🎯', title: 'Metas', sub: `${data.goals.length} meta${data.goals.length === 1 ? '' : 's'}` },
    { page: 'rules', emoji: '⚙️', title: 'Reglas', sub: `${data.rules.length} regla${data.rules.length === 1 ? '' : 's'}` },
    { page: 'accounts', emoji: '🏦', title: 'Cuentas', sub: `${data.accounts.length} cuenta${data.accounts.length === 1 ? '' : 's'}` },
    { page: 'settings', emoji: '🔧', title: 'Ajustes y datos', sub: 'Moneda, importar, exportar' },
  ];
  return (
    <>
      <Header title="Más" />
      <div className="card flush">
        {items.map((i) => (
          <button className="row" key={i.page} onClick={() => nav.open(i.page)}>
            <span className="badge" style={{ background: 'var(--surface-2)' }}>{i.emoji}</span>
            <div className="grow"><div className="title">{i.title}</div><div className="sub">{i.sub}</div></div>
            <span className="chev">›</span>
          </button>
        ))}
      </div>
      <p className="small faint" style={{ textAlign: 'center', marginTop: 20 }}>{mode === 'remote' ? <>Wealth · conectado a Supabase{remote?.email ? ` como ${remote.email}` : ''}</> : 'Wealth · tus datos se guardan solo en este dispositivo.'}</p>
    </>
  );
}

const CURRENCIES = ['USD', 'EUR', 'MXN', 'COP', 'ARS', 'CLP', 'PEN', 'GTQ', 'DOP', 'UYU', 'BRL', 'GBP', 'CAD'];

export function SettingsScreen() {
  const store = useStore();
  const { data, actions, mode } = store;
  const nav = useNav();
  const fileRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null);
  const [csvAccount, setCsvAccount] = useState(data.accounts[0]?.id ?? '');
  const s = data.settings;

  const download = (name: string, body: string, type: string) => {
    const url = URL.createObjectURL(new Blob([body], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportCSV = () => {
    const cat = new Map(data.categories.map((c) => [c.id, c.name]));
    const acc = new Map(data.accounts.map((a) => [a.id, a.name]));
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = ['date,name,amount,category,account,note,ignored'];
    for (const t of data.transactions) {
      lines.push([t.date, t.name, (t.amount / 100).toFixed(2), cat.get(t.categoryId) ?? '', acc.get(t.accountId) ?? '', t.note ?? '', t.ignored].map(esc).join(','));
    }
    download(`wealth-movimientos-${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'), 'text/csv');
  };

  const remote = mode === 'remote' ? store.remote : null;
  const [rate, setRate] = useState(String(s.usdRate ?? ''));

  return (
    <>
      <Header title="Ajustes" onBack={nav.back} />
      {remote && (
        <Card title="Cuenta">
          <div className="small muted" style={{ marginBottom: 12 }}>
            Conectado a Supabase como <strong>{remote.email}</strong>
            <br />
            {remote.syncing ? 'Sincronizando…' : remote.lastSync ? `Última sincronización: ${new Date(remote.lastSync).toLocaleString('es-419', { dateStyle: 'short', timeStyle: 'short' })}` : 'Sin sincronizar'}
            {remote.error && <><br /><span className="neg">Error: {remote.error}</span></>}
          </div>
          <button className="btn secondary" disabled={remote.syncing} onClick={remote.reload}>Sincronizar ahora</button>
          <button className="btn danger" onClick={() => { if (confirm('¿Cerrar sesión en este dispositivo?')) remote.signOut(); }}>Cerrar sesión</button>
        </Card>
      )}
      <Card title="Preferencias">
        <Field label="Moneda">
          <select className="select" value={s.currency} disabled={!!remote} onChange={(e) => actions.setSettings({ currency: e.target.value })}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        {remote && (
          <Field label="Tipo de cambio (soles por 1 USD)">
            <input className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)}
              onBlur={() => {
                const v = Number(rate.replace(',', '.'));
                if (Number.isFinite(v) && v > 0 && v < 100) { actions.setSettings({ usdRate: v }); toast('Tipo de cambio actualizado'); }
                else setRate(String(s.usdRate ?? ''));
              }} />
            <div className="small faint" style={{ margin: '6px 4px 0' }}>Fijo por ahora: se usa para convertir tus movimientos en dólares a soles.</div>
          </Field>
        )}
        <Field label="Límite de gasto mensual">
          <Segmented<SpendLimitMode> value={s.spendLimitMode} onChange={(v) => actions.setSettings({ spendLimitMode: v })}
            options={[['budget', 'Presupuesto'], ['income', 'Ingreso'], ['custom', 'Fijo']]} />
        </Field>
        {s.spendLimitMode === 'custom' && (
          <Field label="Monto fijo"><MoneyInput value={s.customLimit ?? null} onChange={(v) => actions.setSettings({ customLimit: v ?? undefined })} /></Field>
        )}
      </Card>

      {remote ? (
        <Card title="Exportar">
          <button className="btn secondary" onClick={exportCSV}>Exportar movimientos (CSV)</button>
        </Card>
      ) : (
        <>
          <Card title="Importar movimientos (CSV)">
            <p className="small muted" style={{ marginTop: 0 }}>Columnas: fecha, descripción y monto (gastos en negativo). Opcional: categoría y cuenta. Los duplicados se omiten y se aplican tus reglas.</p>
            <Field label="Cuenta por defecto">
              <select className="select" value={csvAccount} onChange={(e) => setCsvAccount(e.target.value)}>
                {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
            <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const r = actions.importCSV(await f.text(), csvAccount);
              toast(r.errors.length && !r.added ? r.errors[0] : `${r.added} importados · ${r.skipped} duplicados${r.errors.length ? ` · ${r.errors.length} con error` : ''}`);
            }} />
            <button className="btn" onClick={() => fileRef.current?.click()}>Elegir archivo CSV</button>
            <button className="btn secondary" onClick={exportCSV}>Exportar movimientos (CSV)</button>
          </Card>

          <Card title="Copia de seguridad">
            <button className="btn secondary" onClick={() => download(`wealth-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json')}>
              Exportar todo (JSON)
            </button>
            <input ref={jsonRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const d = JSON.parse(await f.text()) as AppData;
                if (d?.version !== 1 || !Array.isArray(d.transactions)) throw new Error('formato');
                if (confirm('Esto reemplazará todos tus datos actuales. ¿Continuar?')) { actions.replaceAll(d); toast('Copia restaurada'); }
              } catch { toast('El archivo no es una copia válida de Wealth'); }
            }} />
            <button className="btn secondary" onClick={() => jsonRef.current?.click()}>Restaurar copia (JSON)</button>
          </Card>

          <Card title="Datos">
            <button className="btn secondary" onClick={() => { if (confirm('¿Reemplazar tus datos por los datos de ejemplo?')) { actions.loadDemo(); toast('Datos de ejemplo cargados'); } }}>Cargar datos de ejemplo</button>
            <button className="btn danger" onClick={() => { if (confirm('¿Borrar todos los datos de este dispositivo? No se puede deshacer.')) { actions.resetAll(); toast('Datos borrados'); } }}>Borrar todos los datos</button>
          </Card>
        </>
      )}
    </>
  );
}
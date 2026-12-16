import { useMemo, useState } from 'react';
import type { Cents, Rule } from '../model';
import { uid } from '../model';
import { useLookups, useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { CatBadge, CategoryPicker, Empty, Field, Header, Money, MoneyInput, Segmented, Sheet, Toggle, toast, useMoney } from '../ui/kit';
import { matchingTransactions } from '../logic/rules';

export function Rules() {
  const { data, actions, mode } = useStore();
  const { cat } = useLookups();
  const nav = useNav();
  const local = mode === 'local';
  const money = useMoney();
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const rules = [...data.rules].sort((a, b) => a.priority - b.priority);

  const describe = (r: Rule) => {
    const m = r.match;
    const parts: string[] = [];
    if (m.nameContains) parts.push(`contiene “${m.nameContains}”`);
    if (m.nameIs) parts.push(`es “${m.nameIs}”`);
    if (m.amountMin != null && m.amountMax != null) parts.push(`entre ${money(m.amountMin)} y ${money(m.amountMax)}`);
    else if (m.amountMin != null) parts.push(`≥ ${money(m.amountMin)}`);
    else if (m.amountMax != null) parts.push(`≤ ${money(m.amountMax)}`);
    return parts.join(' · ') || 'Sin condiciones';
  };
  const effect = (r: Rule) => [
    r.actions.categoryId && `${cat.get(r.actions.categoryId)?.emoji ?? ''} ${cat.get(r.actions.categoryId)?.name ?? ''}`,
    r.actions.rename && `renombrar a “${r.actions.rename}”`,
    r.actions.ignored === 'budget' ? 'fuera del presupuesto' : r.actions.ignored === 'everything' ? 'ignorar' : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <Header title="Reglas" onBack={nav.back} right={local && <button className="icon-btn filled" aria-label="Nueva regla" onClick={() => setEditing('new')}>＋</button>} />
      <p className="small muted" style={{ margin: '0 4px 12px' }}>{local ? 'Las reglas se aplican a cada movimiento nuevo o importado, en orden de prioridad.' : 'Reglas de tu base (solo lectura). Las aplica la base de datos al registrar movimientos sin confirmar; el número indica cuántos movimientos coinciden.'}</p>
      {rules.length === 0 && <Empty emoji="⚙️" title="Sin reglas">Crea una para clasificar movimientos automáticamente.</Empty>}
      {rules.length > 0 && (
        <div className="card flush">
          {rules.map((r) => (
            <button className="row" key={r.id} onClick={() => (local ? setEditing(r) : toast('Solo lectura: las reglas vienen de tu base de Supabase.'))} style={r.enabled ? undefined : { opacity: 0.5 }}>
              <span className="badge" style={{ background: 'var(--surface-2)', fontSize: 14, fontWeight: 700 }}>{r.priority}</span>
              <div className="grow"><div className="title">Si el nombre {describe(r)}</div><div className="sub">→ {effect(r)}</div></div>
              <span className="small faint num">{matchingTransactions(r, data.transactions).length}</span>
            </button>
          ))}
        </div>
      )}
      {local && rules.length > 0 && (
        <button className="btn secondary" style={{ marginTop: 12 }} onClick={() => { const n = actions.applyRulesToAll(); toast(`${n} movimiento${n === 1 ? '' : 's'} actualizado${n === 1 ? '' : 's'}`); }}>
          Aplicar a todos los movimientos
        </button>
      )}
      {editing && <RuleSheet value={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RuleSheet({ value, onClose }: { value: Rule | null; onClose: () => void }) {
  const { data, actions } = useStore();
  const { cat } = useLookups();
  const [r, setR] = useState<Rule>(value ?? { id: uid(), priority: data.rules.length + 1, enabled: true, match: { nameContains: '' }, actions: {} });
  const [nameMode, setNameMode] = useState<'contains' | 'is'>(value?.match.nameIs ? 'is' : 'contains');
  const [picking, setPicking] = useState(false);
  const nameValue = nameMode === 'is' ? r.match.nameIs ?? '' : r.match.nameContains ?? '';
  const setName = (v: string, mode = nameMode) =>
    setR({ ...r, match: { ...r.match, nameContains: mode === 'contains' ? v : undefined, nameIs: mode === 'is' ? v : undefined } });
  const setAmt = (k: 'amountMin' | 'amountMax', v: Cents | null) => setR({ ...r, match: { ...r.match, [k]: v ?? undefined } });
  const preview = useMemo(() => matchingTransactions(r, data.transactions), [r, data.transactions]);
  const hasAction = !!(r.actions.categoryId || r.actions.rename || r.actions.ignored);

  if (picking) {
    return <Sheet title="Asignar categoría" onClose={() => setPicking(false)}><CategoryPicker value={r.actions.categoryId} onPick={(id) => { setR({ ...r, actions: { ...r.actions, categoryId: id } }); setPicking(false); }} /></Sheet>;
  }
  return (
    <Sheet title={value ? 'Editar regla' : 'Nueva regla'} onClose={onClose}>
      <div className="section-label" style={{ marginTop: 0 }}>Si…</div>
      <Segmented value={nameMode} onChange={(m) => { setNameMode(m); setName(nameValue, m); }} options={[['contains', 'El nombre contiene'], ['is', 'El nombre es']]} />
      <Field label="Texto"><input className="input" value={nameValue} onChange={(e) => setName(e.target.value)} placeholder="Ej. cafe" /></Field>
      <div className="grid2">
        <Field label="Monto mínimo"><MoneyInput value={r.match.amountMin ?? null} onChange={(v) => setAmt('amountMin', v)} placeholder="—" /></Field>
        <Field label="Monto máximo"><MoneyInput value={r.match.amountMax ?? null} onChange={(v) => setAmt('amountMax', v)} placeholder="—" /></Field>
      </div>
      <div className="section-label">Entonces…</div>
      <div className="card flush">
        <button className="row" onClick={() => setPicking(true)}>
          <CatBadge cat={r.actions.categoryId ? cat.get(r.actions.categoryId) : undefined} size={32} />
          <div className="grow"><div className="sub">Categoría</div><div className="title">{r.actions.categoryId ? cat.get(r.actions.categoryId)?.name : 'No cambiar'}</div></div>
          {r.actions.categoryId && <span className="icon-btn" onClick={(e) => { e.stopPropagation(); setR({ ...r, actions: { ...r.actions, categoryId: undefined } }); }}>✕</span>}
        </button>
      </div>
      <Field label="Renombrar a (opcional)"><input className="input" value={r.actions.rename ?? ''} onChange={(e) => setR({ ...r, actions: { ...r.actions, rename: e.target.value || undefined } })} /></Field>
      <Field label="Incluir en">
        <Segmented<'none' | 'budget' | 'everything'> value={r.actions.ignored ?? 'none'}
          onChange={(v) => setR({ ...r, actions: { ...r.actions, ignored: v === 'none' ? undefined : v } })}
          options={[['none', 'No cambiar'], ['budget', 'Sin presupuesto'], ['everything', 'Ignorar']]} />
      </Field>
      <div className="grid2">
        <Field label="Prioridad"><input className="input" type="number" inputMode="numeric" min={1} value={r.priority} onChange={(e) => setR({ ...r, priority: Math.max(1, Number(e.target.value) || 1) })} /></Field>
        <div className="card" style={{ marginBottom: 14, padding: '0 12px' }}><Toggle label="Activa" checked={r.enabled} onChange={(v) => setR({ ...r, enabled: v })} /></div>
      </div>
      <div className="section-label">Vista previa · {preview.length} coincidencias</div>
      <div className="card flush">
        {preview.slice(0, 5).map((t) => (
          <div className="row" key={t.id}><div className="grow"><div className="title">{t.name}</div><div className="sub">{t.date}</div></div><div className="amount"><Money c={t.amount} sign /></div></div>
        ))}
        {preview.length === 0 && <p className="muted small" style={{ padding: '8px 16px' }}>Ningún movimiento coincide todavía.</p>}
      </div>
      <button className="btn" disabled={!hasAction || preview.length === 0 && !nameValue.trim()} onClick={() => {
        const n = actions.applyRulesToAll(r);
        toast(`Regla guardada · ${n} actualizado${n === 1 ? '' : 's'}`); onClose();
      }}>Guardar y aplicar</button>
      {value && <button className="btn danger" onClick={() => { actions.deleteRule(value.id); onClose(); }}>Eliminar regla</button>}
    </Sheet>
  );
}

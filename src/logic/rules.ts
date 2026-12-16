import type { Rule, Transaction } from '../model';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Todas las condiciones definidas deben cumplirse (spec §5.4). */
export function ruleMatches(rule: Rule, t: Transaction): boolean {
  const m = rule.match;
  const name = fold(t.originalName || t.name);
  const abs = Math.abs(t.amount);
  let any = false;
  if (m.nameContains) { any = true; if (!name.includes(fold(m.nameContains))) return false; }
  if (m.nameIs) { any = true; if (name !== fold(m.nameIs)) return false; }
  if (m.amountMin != null) { any = true; if (abs < m.amountMin) return false; }
  if (m.amountMax != null) { any = true; if (abs > m.amountMax) return false; }
  if (m.accountIds?.length) { any = true; if (!m.accountIds.includes(t.accountId)) return false; }
  return any; // una regla sin condiciones no coincide con nada
}

/** Aplica reglas por prioridad; cada campo lo escribe solo la primera regla que lo toca. */
export function applyRules(t: Transaction, rules: Rule[]): Transaction {
  const sorted = rules.filter((r) => r.enabled).sort((a, b) => a.priority - b.priority);
  const written = new Set<string>();
  let out = t;
  const ruleIds: string[] = [];
  for (const r of sorted) {
    if (!ruleMatches(r, t)) continue;
    let touched = false;
    const a = r.actions;
    if (a.categoryId && !written.has('category')) { out = { ...out, categoryId: a.categoryId }; written.add('category'); touched = true; }
    if (a.rename && !written.has('name')) { out = { ...out, name: a.rename }; written.add('name'); touched = true; }
    if (a.ignored && !written.has('ignored')) { out = { ...out, ignored: a.ignored }; written.add('ignored'); touched = true; }
    if (touched) ruleIds.push(r.id);
  }
  return ruleIds.length ? { ...out, ruleIds } : out;
}

export const matchingTransactions = (rule: Rule, txns: Transaction[]) => txns.filter((t) => ruleMatches(rule, t));

import type { Cents } from '../model';

/** Español latinoamericano: "$2,205.57" (el locale 'es' genérico no agrupa miles de 4 dígitos). */
export const LOCALE = 'es-419';

const cache = new Map<string, Intl.NumberFormat>();
const fmt = (currency: string, compact: boolean) => {
  const key = `${currency}|${compact}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currency === 'PEN' ? 'es-PE' : LOCALE, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      ...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    });
    cache.set(key, f);
  }
  return f;
};

export interface MoneyOpts {
  /** Muestra '+' en positivos. */
  sign?: boolean;
  /** Sin decimales cuando el monto es entero. */
  whole?: boolean;
  compact?: boolean;
}

export function formatMoney(c: Cents, currency: string, opts: MoneyOpts = {}): string {
  const value = c / 100;
  let s: string;
  if (opts.compact && Math.abs(value) >= 10_000) s = fmt(currency, true).format(value);
  else {
    s = fmt(currency, false).format(value);
    if (opts.whole && c % 100 === 0) s = s.replace(/[.,]00(?=\D*$)/, '');
  }
  return opts.sign && c > 0 ? `+${s}` : s;
}

/**
 * Convierte texto a centavos aceptando "1.234,56", "1,234.56", "-12", "12,5".
 * El separador decimal es el último '.' o ',' seguido de 1–2 dígitos al final.
 */
export function parseMoney(input: string): Cents | null {
  let s = input.trim().replace(/[\s ]/g, '').replace(/[^\d.,\-()]/g, '');
  if (!s) return null;
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) { negative = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1); }
  if (s.endsWith('-')) { negative = !negative; s = s.slice(0, -1); }
  const m = s.match(/^(.*?)[.,](\d{1,2})$/);
  let intPart = s;
  let frac = '';
  if (m) { intPart = m[1]; frac = m[2]; }
  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d*$/.test(intPart) || (intPart === '' && frac === '')) return null;
  const cents = Number(intPart || '0') * 100 + Number(frac.padEnd(2, '0') || '0');
  if (!Number.isFinite(cents)) return null;
  return negative ? -cents : cents;
}

export const sumCents = (xs: Cents[]): Cents => xs.reduce((a, b) => a + b, 0);

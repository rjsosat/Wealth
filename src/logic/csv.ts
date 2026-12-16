import type { Cents, ISODate } from '../model';
import { parseMoney } from '../lib/money';
import { normalizeName } from './recurring';

/** Parser CSV con comillas y separador autodetectado (',' ';' o tab). */
export function parseCSV(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = [';', '\t', ','].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best), ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

const HEADERS = {
  date: ['date', 'fecha', 'fecha operacion', 'fecha de operacion', 'posted date', 'transaction date'],
  name: ['name', 'description', 'descripcion', 'concepto', 'detalle', 'merchant', 'payee'],
  amount: ['amount', 'monto', 'importe', 'valor'],
  category: ['category', 'categoria'],
  account: ['account', 'cuenta'],
};

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export interface CsvDraft {
  date: ISODate;
  name: string;
  amount: Cents;
  category?: string;
  account?: string;
}

export interface CsvResult {
  drafts: CsvDraft[];
  errors: string[];
}

/** DD/MM si algún primer campo > 12; si no MM/DD (spec §5.10). */
function detectDayFirst(values: string[]): boolean {
  return values.some((v) => {
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    return m ? Number(m[1]) > 12 : false;
  });
}

function toISODate(v: string, dayFirst: boolean): ISODate | null {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  const [day, month] = dayFirst ? [a, b] : [b, a];
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function csvToDrafts(text: string): CsvResult {
  const rows = parseCSV(text);
  if (rows.length < 2) return { drafts: [], errors: ['El archivo no tiene filas de datos.'] };
  const header = rows[0].map(fold);
  const col = (keys: string[]) => header.findIndex((h) => keys.includes(h));
  const idx = { date: col(HEADERS.date), name: col(HEADERS.name), amount: col(HEADERS.amount), category: col(HEADERS.category), account: col(HEADERS.account) };
  const missing = (['date', 'name', 'amount'] as const).filter((k) => idx[k] < 0);
  if (missing.length) return { drafts: [], errors: [`Faltan columnas: ${missing.join(', ')}.`] };
  const body = rows.slice(1);
  const dayFirst = detectDayFirst(body.map((r) => r[idx.date] ?? ''));
  const drafts: CsvDraft[] = [];
  const errors: string[] = [];
  body.forEach((r, i) => {
    const date = toISODate(r[idx.date] ?? '', dayFirst);
    const amount = parseMoney(r[idx.amount] ?? '');
    const name = (r[idx.name] ?? '').trim();
    if (!date || amount == null || !name) { errors.push(`Fila ${i + 2}: no se pudo leer.`); return; }
    drafts.push({
      date, name, amount,
      category: idx.category >= 0 ? r[idx.category]?.trim() || undefined : undefined,
      account: idx.account >= 0 ? r[idx.account]?.trim() || undefined : undefined,
    });
  });
  return { drafts, errors };
}

export const dedupeKey = (d: { date: ISODate; amount: Cents; name: string }) => `${d.date}|${d.amount}|${normalizeName(d.name)}`;

/**
 * One tiny database interface, two adapters (Postgres in production, PGlite locally).
 * Both run the same SQL from supabase/migrations and the same queries from server/db/*.
 * Every query names its table as saxtrap.<table> and uses parameters only.
 */
export interface Q { query<T = any>(text: string, params?: unknown[]): Promise<T[]> }
export interface Db extends Q { kind: 'postgres' | 'pglite'; tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; close(): Promise<void> }

/** Dates become epoch ms and bigints become numbers, so both adapters return the same shapes. */
export function normRow<T>(row: any): T {
  for (const k in row) {
    const v = row[k];
    if (v instanceof Date) row[k] = v.getTime();
    else if (typeof v === 'bigint') row[k] = Number(v);
  }
  return row as T;
}
export const normRows = <T>(rows: any[]): T[] => rows.map((r) => normRow<T>(r));

export type ColType = 'text' | 'num' | 'int' | 'ts' | 'date' | 'arr' | 'uuid' | 'bool' | 'json';
export type Spec = Record<string, ColType>;

/** SQL expression that reads parameter n as the column type. Values always travel as text, numbers or booleans. */
export function cast(n: number, t: ColType): string {
  switch (t) {
    case 'num': return `$${n}::float8`;
    case 'int': return `$${n}::int`;
    case 'ts': return `to_timestamp($${n}::float8 / 1000.0)`;
    case 'date': return `$${n}::text::date`;
    case 'arr': return `coalesce(array(select jsonb_array_elements_text($${n}::text::jsonb)), '{}')`;
    case 'uuid': return `$${n}::text::uuid`;
    case 'bool': return `$${n}::boolean`;
    case 'json': return `$${n}::text::jsonb`;
    default: return `$${n}::text`;
  }
}
export function param(v: unknown, t: ColType): unknown {
  if (v === undefined || v === null) return null;
  if (t === 'arr' || t === 'json') return JSON.stringify(v);
  if (t === 'num' || t === 'int' || t === 'ts') { const n = Number(v); return Number.isFinite(n) ? n : null; }
  if (t === 'bool') return !!v;
  if (t === 'date' || t === 'uuid') return v === '' ? null : String(v);
  return String(v);
}

/** Build "col = $n, ..." for the whitelisted fields present in a patch. */
export function buildSet(patch: Record<string, unknown>, spec: Spec, start = 1) {
  const sets: string[] = []; const params: unknown[] = []; const fields: string[] = [];
  for (const [k, t] of Object.entries(spec)) {
    if (!(k in patch) || patch[k] === undefined) continue;
    params.push(param(patch[k], t));
    sets.push(`${k} = ${cast(start + params.length - 1, t)}`);
    fields.push(k);
  }
  return { sql: sets.join(', '), params, fields };
}

export async function insertRow(q: Q, table: string, values: Record<string, unknown>, spec: Spec) {
  const cols: string[] = []; const exprs: string[] = []; const params: unknown[] = [];
  for (const [k, t] of Object.entries(spec)) {
    if (!(k in values) || values[k] === undefined) continue;
    params.push(param(values[k], t)); cols.push(k); exprs.push(cast(params.length, t));
  }
  await q.query(`insert into saxtrap.${table} (${cols.join(', ')}) values (${exprs.join(', ')})`, params);
}

export class HttpError extends Error { constructor(public status: number, message: string, public code = 'op') { super(message); } }
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function uuid(v: unknown, what = 'id'): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, `Bad ${what}.`);
  return v.toLowerCase();
}
export const str = (v: unknown, max = 5000) => String(v ?? '').slice(0, max);

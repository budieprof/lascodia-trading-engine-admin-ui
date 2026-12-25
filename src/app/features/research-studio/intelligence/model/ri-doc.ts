/**
 * Engine JSON documents as labelled facts (redesign brief §3.5; `app-ri-doc-facts`). Pure: `ri-doc.spec.ts` drives it.
 * Known keys keep the caller's labels and units; other top-level keys follow in the engine's order with their names
 * spaced; a nested value is summarised, never dropped (the verbatim document sits under "As recorded"). A null value is
 * "not recorded", never 0.
 */
import { spaced, type RkFact } from '@shared/components/research-kit';

export interface DocFieldSpec {
  key: string;
  label: string;
  unit?: string;
  hint?: string;
  mono?: boolean;
  wide?: boolean;
  /** Format the value (a UTC instant, a percentage …). */
  format?: (v: unknown) => string;
}

function scalarText(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number')
    return Number.isFinite(v)
      ? new Intl.NumberFormat('en-GB', { maximumFractionDigits: 6 }).format(v)
      : null;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) {
    if (v.every((x) => x === null || ['string', 'number', 'boolean'].includes(typeof x)))
      return v.length ? v.map((x) => scalarText(x) ?? '—').join(', ') : 'none';
    return `${v.length} ${v.length === 1 ? 'item' : 'items'} (see As recorded)`;
  }
  if (typeof v === 'object') {
    const n = Object.keys(v as object).length;
    return `${n} ${n === 1 ? 'field' : 'fields'} (see As recorded)`;
  }
  return String(v);
}

/** The document's facts: known fields first, then the remaining top-level keys. A non-object document → one fact. */
export function docFacts(doc: unknown, fields: readonly DocFieldSpec[] = []): RkFact[] {
  if (doc === null || doc === undefined || doc === '') return [];
  if (typeof doc !== 'object' || Array.isArray(doc)) {
    return [{ label: 'Value', value: scalarText(doc), wide: true, empty: 'not recorded' }];
  }
  const o = doc as Record<string, unknown>;
  const out: RkFact[] = [];
  const seen = new Set<string>();
  for (const f of fields) {
    seen.add(f.key);
    if (!(f.key in o)) continue;
    const v = o[f.key];
    out.push({
      label: f.label,
      value: v === null || v === undefined ? null : f.format ? f.format(v) : scalarText(v),
      ...(f.unit ? { unit: f.unit } : {}),
      ...(f.hint ? { hint: f.hint } : {}),
      ...(f.mono ? { mono: true } : {}),
      ...(f.wide ? { wide: true } : {}),
      empty: 'not recorded',
    });
  }
  for (const [k, v] of Object.entries(o)) {
    if (seen.has(k)) continue;
    const text = scalarText(v);
    out.push({
      label: spaced(k),
      value: text,
      empty: 'not recorded',
      ...(text && text.length > 60 ? { wide: true } : {}),
    });
  }
  return out;
}

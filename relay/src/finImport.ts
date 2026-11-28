// The money's import, what the relay's tools share with the record (scripts/record.ts fin-import, scripts/fin-sync.ts;
// src/finance.ts importRows): dependency-free, as Node runs the tools by stripping types (no parameter properties
// anywhere they import).

/** An import request's rows at most (record.ts sends FIN_IMPORT_CHUNK, fin-sync.ts its CHUNK). */
export const FIN_IMPORT_MAX = 500;
/** The import's event ids' prefix (`fin-imp-<slot>`): no phone may send one (store.ts keep), so a slot whose event id
 *  starts with it was written last by the import. */
export const FIN_IMPORT_ID = 'fin-imp-';

/** A value as JSON with its objects' keys sorted (two payloads equal whatever their key order). */
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

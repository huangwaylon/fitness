// What a client sends for お金: a slot's data without the import's mark (the record's alone: it carries it over on an
// edit). Pure.
type Data = Record<string, unknown>;

/** A slot's data as it is sent: never the import's mark. */
export function wire<T extends object>(d: T): Omit<T, 'imp'> & Data {
  const { imp: _imp, ...rest } = d as T & { imp?: unknown };
  return rest as Omit<T, 'imp'> & Data;
}

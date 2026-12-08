// Guards for untrusted JSON (a reply, a stored record, a peer's message), one meaning per name. Pure, imports
// nothing, so the relay and the bots' Workers may use them.

/** A plain object (not null, not an array). */
export const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A finite number. */
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A string with something besides spaces in it, at most `max` long. */
export const isText = (v: unknown, max = Infinity): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
/** A finite number, else null (a reply's optional figure). */
export const numOrNull = (v: unknown): number | null => (isNum(v) ? v : null);
/** A string, else null. */
export const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);
/** An array's strings (anything else in it, or no array, left out). */
export const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

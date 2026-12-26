/**
 * Copying a battle to try something out on. The C++ core has its own version of both functions (js.h): tools/generate-cpp.mjs calls those
 * instead of translating this file.
 */

/** By class: which fields can hold an object, and how many fields there were when that was worked out. */
type Fields = Map<object, { count: number; names: string[] }>;
const known = new Map<ReadonlySet<string>, Fields>();

/** A copy of x and of everything it leads to, each thing once. What hangs on a property named in `shared` stays the same thing. */
export function copyTree<T>(x: T, shared: ReadonlySet<string>): T {
  let fields = known.get(shared);
  if (!fields) known.set(shared, (fields = new Map()));
  const classes = fields, seen = new Map<object, object>();
  const copy = (v: object): object => {
    const done = seen.get(v);
    if (done) return done;
    if (Array.isArray(v)) { const out: unknown[] = v.slice(); seen.set(v, out); for (let i = 0; i < out.length; i++) { const w = out[i]; if (typeof w === "object" && w !== null) out[i] = copy(w); } return out; }
    if (v instanceof Map) { const out = new Map(); seen.set(v, out); if (v.size) for (const [k, w] of v) out.set(any(k), any(w)); return out; }
    if (v instanceof Set) { const out = new Set(); seen.set(v, out); if (v.size) for (const w of v) out.add(any(w)); return out; }
    // written this way the copy is as quick to work with as the original, however many properties it has (Object.assign and the like make a slow one)
    const kind = Object.getPrototypeOf(v) as object, out = { __proto__: kind, ...v } as Record<string, unknown>;
    seen.set(v, out);
    if (kind === Object.prototype) { for (const k in out) { const w = out[k]; if (typeof w === "object" && w !== null && !shared.has(k)) out[k] = copy(w); } return out; }
    const names = fieldsOf(classes, kind, v as Record<string, unknown>, shared);
    for (let i = 0; i < names.length; i++) { const w = out[names[i]]; if (typeof w === "object" && w !== null) out[names[i]] = copy(w); }
    return out;
  };
  const any = (v: unknown): unknown => (typeof v === "object" && v !== null ? copy(v) : v);
  return any(x) as T;
}

/** A class has well over a hundred fields, most of them numbers and flags: one that holds such a thing always does, so it needn't be looked at. */
function fieldsOf(classes: Fields, kind: object, v: Record<string, unknown>, shared: ReadonlySet<string>): string[] {
  const keys = Object.keys(v), was = classes.get(kind);
  if (was && was.count === keys.length) return was.names;
  const names = keys.filter((k) => !shared.has(k) && (was?.names.includes(k) || typeof v[k] === "object" || typeof v[k] === "undefined"));
  classes.set(kind, { count: keys.length, names });
  return names;
}

/** Runs f and gives back its result, a plain number. In C++ everything f made is freed right away. */
export function scratch(f: () => number): number { return f(); }

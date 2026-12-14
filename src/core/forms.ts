import type { Id, SpeciesDef } from "./types";

/**
 * Abilities shared by several species name forms by key ("unleashed", "schooled", "base")
 * instead of by species id. A key resolves against the holder's root species, in this order:
 *   1. the value is already a species id                      -> that id
 *   2. "base"                                                 -> the root species
 *   3. "{root}-{key}" exists                                  -> that form
 *   4. the root species' name contains "({key})" (any case)   -> the root species
 *      (lets a base form that is itself a named stance, e.g. "... (Coffin)", be addressed by key)
 * Returns null when nothing matches.
 */
export function resolveFormKey(species: Map<Id, SpeciesDef> | Record<Id, SpeciesDef>, rootId: Id, key: Id): Id | null {
  const get = (id: Id) => (species instanceof Map ? species.get(id) : species[id]);
  if (get(key)) return key;
  if (key === "base") return get(rootId) ? rootId : null;
  const suffixed = `${rootId}-${key}`;
  if (get(suffixed)) return suffixed;
  const root = get(rootId);
  if (root && root.name.toLowerCase().includes(`(${key.toLowerCase()})`)) return rootId;
  return null;
}

/** Follows baseSpecies links to the species that owns the forms. */
export function rootSpecies(species: Map<Id, SpeciesDef>, id: Id): Id {
  let cur = id;
  for (let i = 0; i < 8; i++) {
    const b = species.get(cur)?.baseSpecies;
    if (!b || !species.has(String(b))) break;
    cur = String(b);
  }
  return cur;
}

/** Every form key an ability's hooks refer to (used by the validator and the converter). */
export function formKeysOf(hooks: {
  onHpThreshold?: { formChange?: Id; aboveForm?: Id; belowForm?: Id };
  onBeforeMove?: { stance?: { offensiveForm: Id; defensiveForm: Id } };
}): Id[] {
  const out: Id[] = [];
  const th = hooks.onHpThreshold;
  if (th?.formChange) out.push(th.formChange);
  if (th?.aboveForm) out.push(th.aboveForm);
  if (th?.belowForm) out.push(th.belowForm);
  const st = hooks.onBeforeMove?.stance;
  if (st) out.push(st.offensiveForm, st.defensiveForm);
  return out;
}

/** Converts 25 -> 0.25 while leaving fractions alone. */
export const frac = (v: number | undefined): number => (v === undefined ? 0 : v > 1 ? v / 100 : v);

import { GameState, type GameStateData, SAVE_VERSION } from "./gameState";

/** FNV-1a hash of the payload, stored alongside it to detect truncated or hand-edited saves. */
function checksum(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export interface SaveEnvelope { format: "tamer-save"; version: number; savedAt: string; checksum: string; payload: string }

export function serializeSave(state: GameState): string {
  const payload = JSON.stringify(state.d);
  const env: SaveEnvelope = { format: "tamer-save", version: SAVE_VERSION, savedAt: new Date().toISOString(), checksum: checksum(payload), payload };
  return JSON.stringify(env);
}

export class SaveError extends Error {}

/** Migrations keyed by the version they upgrade FROM. Add entries when GameStateData changes. */
const MIGRATIONS: Record<number, (d: any) => any> = {
  // v1 stored the tile the player stood on; v2 stores the player's centre in tile units
  1: (d) => ({ ...d, position: d.position ? { ...d.position, x: d.position.x + 0.5, y: d.position.y + 0.5 } : d.position }),
};

export function deserializeSave(text: string): GameState {
  let env: SaveEnvelope;
  try { env = JSON.parse(text); } catch { throw new SaveError("Save file is not valid JSON"); }
  if (env?.format !== "tamer-save" || typeof env.payload !== "string") throw new SaveError("Not a save file");
  if (checksum(env.payload) !== env.checksum) throw new SaveError("Save file checksum mismatch (corrupted or edited)");
  let d = JSON.parse(env.payload);
  let v = env.version;
  while (v < SAVE_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new SaveError(`No migration from save version ${v}`);
    d = m(d); v++;
  }
  if (v > SAVE_VERSION) throw new SaveError(`Save version ${v} is newer than this build (${SAVE_VERSION})`);
  const required: (keyof GameStateData)[] = ["switches", "variables", "reputation", "fastTravel", "chapter", "party", "bag", "position"];
  for (const k of required) if (!(k in d)) throw new SaveError(`Save is missing "${k}"`);
  d.version = SAVE_VERSION;
  return new GameState(d as GameStateData);
}

/** Storage backends. Browser uses localStorage; Node (tests/tools) can use the file adapter. */
export interface SaveStorage { write(slot: string, text: string): void | Promise<void>; read(slot: string): string | null | Promise<string | null> }

export const localStorageBackend = (prefix = "tamer-save-"): SaveStorage => ({
  write: (slot, text) => localStorage.setItem(prefix + slot, text),
  read: (slot) => localStorage.getItem(prefix + slot),
});

export async function saveGame(store: SaveStorage, slot: string, state: GameState) { await store.write(slot, serializeSave(state)); }
export async function loadGame(store: SaveStorage, slot: string): Promise<GameState | null> {
  const t = await store.read(slot);
  return t == null ? null : deserializeSave(t);
}

import type { GameData } from "./data";
import { randInt, type Rng } from "./rng";
import type { MoveDef, TrainerMon } from "./types";

/**
 * A team picked at random, for test battles: fully grown species in their plain form, one of their abilities, moves they can know at
 * that level (two different types of attack where there are any) and an item that does something in battle.
 */
export function randomTeam(data: GameData, rng: Rng, level: number, size = 6): TrainerMon[] {
  const pick = <T,>(a: T[]): T => a[randInt(rng, 0, a.length - 1)];
  const grown = [...data.species.values()].filter((s) => /^\d+$/.test(s.id) && !s.evolutions?.length && s.learnset.length);
  const items = [...data.items.values()].filter((i) => i.category === "held" && i.held && Object.keys(i.held).length && !i.held.species && !i.held.stuckTo && !i.stub && !i.megaStone && !i.crest).map((i) => i.id);
  const attack = (m: MoveDef): boolean => m.category !== "status" && (m.power ?? 0) >= 50;
  const team: TrainerMon[] = [];
  while (team.length < size && grown.length) {
    const sp = grown.splice(randInt(rng, 0, grown.length - 1), 1)[0];
    const left = data.legalMoves(sp.id, level).map((id) => data.getMove(id));
    const take = (of: MoveDef[]): void => { if (!of.length) return; const m = pick(of); left.splice(left.indexOf(m), 1); moves.push(m); };
    const moves: MoveDef[] = [];
    take(left.filter((m) => attack(m) && sp.types.includes(m.type)));
    take(left.filter((m) => attack(m) && m.type !== moves[0]?.type));
    while (moves.length < 4 && left.length) take(left);
    if (!moves.some((m) => m.category !== "status")) continue;
    const abilities = [...sp.abilities, ...(sp.hiddenAbility ? [sp.hiddenAbility] : [])].filter((a) => data.abilities.has(a));
    team.push({ speciesId: sp.id, level, moves: moves.map((m) => m.id), ...(abilities.length ? { ability: pick(abilities) } : {}), item: items.length ? pick(items) : null });
  }
  return team;
}

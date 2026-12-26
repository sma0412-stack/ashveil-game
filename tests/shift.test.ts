import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire "Emberkit" (Speed 65), 2 Water "Rillfin" (60), 3 Grass "Sproutle" (45), 4 Stone/Earth "Pebblor" (30), 5 Normal/Air "Galewing" (60).
const parts = { moves: { spree: { power: 40, rampage: { min: 3, max: 3 } } as never }, abilities: { growl: { onSwitchIn: { selfStats: { atk: 1 } } }, veil: { illusion: true } } };

describe('battle style "shift"', () => {
  it("the player hears who comes next and may switch first; both come in at the same time", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([one("4", ["idle"]), one("2", ["idle"], { ability: "growl" })], [one("1", ["idle"]), one("3", ["idle"], { ability: "growl" })], { offersShift: true });
    active(b, 1).hp = 0;
    let lines = turn(b, [use(0)], [use(0)]);
    expect([b.offer, active(b, 1).fainted, b.pendingReplacements(0), lines.some((l) => l.includes("sent out"))]).toEqual([{ slot: 0, to: 1, name: "Sproutle" }, true, [], false]);
    const from = b.log.length;
    b.answerShift(1);
    lines = b.log.slice(from);
    expect([b.offer, active(b, 0).ref.speciesId, active(b, 1).ref.speciesId]).toEqual([null, "2", "3"]);
    expect(lines.slice(0, 3)).toEqual(["Pebblor was withdrawn.", "Rillfin was sent out!", "Foe Sproutle was sent out!"]);
    const [mine, theirs] = order(lines, "Rillfin's Attack", "Foe Sproutle's Attack");
    expect([mine > 2, theirs > mine]).toEqual([true, true]);
  });
  it("staying changes nothing", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([one("4", ["idle"]), one("2", ["idle"])], [one("1", ["idle"]), one("3", ["idle"])], { offersShift: true });
    active(b, 1).hp = 0;
    turn(b, [use(0)], [use(0)]);
    b.answerShift(null);
    expect([b.offer, active(b, 0).ref.speciesId, active(b, 1).ref.speciesId]).toEqual([null, "4", "3"]);
    b.answerShift(1); // nothing was asked
    expect(active(b, 0).ref.speciesId).toBe("4");
  });
  it("nobody is asked in a formal battle", async () => {
    const { one, singles } = await lab(parts);
    const foeTrainer = { id: "t", name: "T", format: "singles" as const, aiTier: 1, party: [], formal: true };
    const b = singles([one("4", ["idle"]), one("2", ["idle"])], [one("1", ["idle"]), one("3", ["idle"])], { offersShift: true, foeTrainer });
    active(b, 1).hp = 0;
    turn(b, [use(0)], [use(0)]);
    expect(b.offer).toBeNull();
  });
  it("is told what an illusion shows", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([one("4", ["idle"]), one("2", ["idle"])], [one("1", ["idle"]), one("3", ["idle"], { ability: "veil" }), one("5", ["idle"])], { offersShift: true });
    active(b, 1).hp = 0;
    turn(b, [use(0)], [use(0)]);
    expect([b.offer!.to, b.offer!.name, b.sides[1].party[1].illusionOf]).toEqual([1, "Galewing", null]);
    b.answerShift(null);
    expect(active(b, 1).name).toBe("Foe Galewing");
  });
  it("isn't asked when there is nobody to switch to, both went down, a rampage goes on, or the battle isn't one against one", async () => {
    const { one, singles, doubles } = await lab(parts);
    const asked = (mine: string[], o: { down?: boolean; moves?: string[]; wild?: boolean; set?: boolean } = {}) => {
      const b = singles(mine.map((s) => one(s, o.moves ?? ["idle"])), [one("4", ["idle"]), one("3", ["idle"])], { offersShift: !o.set, wild: o.wild });
      turn(b, [use(0)], [use(0)]);
      for (const s of o.down ? [0, 1] : [1]) { const c = active(b, s as 0 | 1); c.hp = 1; c.status = "psn"; }
      turn(b, [use(0)], [use(0)]);
      expect(active(b, 1).ref.speciesId === "4").toBe(!!b.offer || !!o.down);
      return !!b.offer;
    };
    expect([asked(["1", "2"]), asked(["1"]), asked(["1", "2"], { down: true }), asked(["1", "2"], { moves: ["spree"] }), asked(["1", "2"], { set: true }), asked(["1", "2"], { wild: true })])
      .toEqual([true, false, false, false, false, false]);
    const b = doubles([one("1", ["idle"]), one("2", ["idle"]), one("3", ["idle"])], [one("1", ["idle"]), one("2", ["idle"]), one("3", ["idle"])], { offersShift: true });
    active(b, 1, 0).hp = 0;
    turn(b, [use(0), use(0, 1)], [use(0), use(0, 1)]);
    expect([b.offer, active(b, 1, 0).ref.speciesId]).toEqual([null, "3"]);
  });
});

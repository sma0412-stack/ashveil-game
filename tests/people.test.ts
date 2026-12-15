import { describe, it, expect } from "vitest";
import { paintPerson, outfitFor, walkFrame, PERSON_W, PERSON_H } from "../src/render/people";

const alpha = (d: Uint8ClampedArray) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };

describe("overworld people", () => {
  it("data outfit fields override the hashed defaults", () => {
    const o = outfitFor("someone", { style: "guard", top: "#112233" });
    expect(o.style).toBe("guard");
    expect(o.top).toBe("#112233");
    expect(outfitFor("someone").skin).toBe(o.skin);
  });

  it("every style paints a figure in all four directions, with an outline at the edge", () => {
    for (const style of ["villager", "child", "elder", "robe", "hood", "guard", "miner", "apron", "hero"] as const) {
      for (let dir = 0; dir < 4; dir++) {
        const d = paintPerson(outfitFor("x", { style }), dir, 0);
        expect(d.length).toBe(PERSON_W * PERSON_H * 4);
        expect(alpha(d)).toBeGreaterThan(150);
        // the lowest opaque pixel in the middle column is dark (outline)
        let y = PERSON_H - 1;
        while (y > 0 && !d[(y * PERSON_W + 13) * 4 + 3]) y--;
        const i = (y * PERSON_W + 13) * 4;
        expect(d[i] + d[i + 1] + d[i + 2]).toBeLessThan(200);
      }
    }
  });

  it("facing left is the mirror of facing right", () => {
    const o = outfitFor("mirror", { style: "villager" });
    const l = paintPerson(o, 1, 0), r = paintPerson(o, 2, 0);
    for (let y = 0; y < PERSON_H; y++) for (let x = 0; x < PERSON_W; x++) {
      const a = (y * PERSON_W + x) * 4, b = (y * PERSON_W + (PERSON_W - 1 - x)) * 4;
      expect(l[a + 3]).toBe(r[b + 3]);
    }
  });

  it("walking cycles step, stand, step, stand; standing still is frame 0", () => {
    expect(walkFrame(1.0, false)).toBe(0);
    const seen = [0, 1, 2, 3].map((k) => walkFrame(k * Math.PI / 2 + 0.1, true));
    expect(seen).toEqual([1, 2, 3, 0]);
  });
});

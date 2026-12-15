import { describe, it, expect } from "vitest";
import { hit, pickHit, endHitFrame, hitAt, setHitOrigin } from "../src/ui/pointer";

describe("pointer hit regions", () => {
  it("answers with the last finished frame, topmost region first", () => {
    const log: string[] = [];
    hit(0, 0, 100, 100, () => log.push("back"));
    hit(10, 10, 20, 20, () => log.push("front"));
    expect(hitAt(15, 15)).toBeUndefined(); // still being drawn
    endHitFrame();
    hitAt(15, 15)!.click();
    hitAt(50, 50)!.click();
    expect(log).toEqual(["front", "back"]);
    expect(hitAt(150, 50)).toBeUndefined();
  });

  it("offsets regions drawn on the lower screen", () => {
    setHitOrigin(330);
    hit(0, 0, 10, 10, () => {});
    setHitOrigin(0);
    endHitFrame();
    expect(hitAt(5, 5)).toBeUndefined();
    expect(hitAt(5, 335)).toBeDefined();
  });

  it("a picked row selects on hover and selects then confirms on click", () => {
    let cursor = 0, confirmed = -1;
    pickHit(0, 0, 50, 20, 3, (i) => (cursor = i), () => (confirmed = cursor));
    endHitFrame();
    hitAt(1, 1)!.hover!();
    expect(cursor).toBe(3);
    cursor = 0;
    hitAt(1, 1)!.click();
    expect(confirmed).toBe(3);
  });
});

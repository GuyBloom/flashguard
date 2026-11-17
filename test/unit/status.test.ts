import { describe, expect, it } from "vitest";
import { emptyStatusCounts, sumStatusCounts } from "../../src/shared/messages";

// The popup's status line and the toolbar badge must cover every frame in a
// tab, not just whichever frame answers first. SPEC.md §6.2.
describe("sumStatusCounts", () => {
  it("returns all zeros for a tab with no reporting frames", () => {
    expect(sumStatusCounts([])).toEqual(emptyStatusCounts());
  });

  it("counts a hidden video in an iframe even when the top frame has none (bug: status always 'No flashing detected')", () => {
    const top = emptyStatusCounts();
    const embed = { ...emptyStatusCounts(), intervening: 1 };
    expect(sumStatusCounts([top, embed]).intervening).toBe(1);
  });

  it("sums every state across frames and tolerates missing keys", () => {
    const total = sumStatusCounts([{ analyzing: 2, unanalyzable: 1 }, { intervening: 1, analyzing: 1 }]);
    expect(total).toEqual({ idle: 0, analyzing: 3, intervening: 1, unanalyzable: 1, allowed: 0 });
  });
});

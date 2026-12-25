import { describe, expect, it } from "vitest";
import {
  PAGE_EDGE_RESISTANCE,
  PAGE_TURN_VELOCITY,
  pagingDragOffset,
  pagingSettleDelta,
} from "./paging";

const WIDTH = 400;

describe("pagingDragOffset", () => {
  it("follows the finger between pages", () => {
    expect(pagingDragOffset(-120, 1, 3, WIDTH)).toBe(-120);
    expect(pagingDragOffset(90, 1, 3, WIDTH)).toBe(90);
  });

  it("resists past the first and last page", () => {
    expect(pagingDragOffset(100, 0, 3, WIDTH)).toBeCloseTo(100 * PAGE_EDGE_RESISTANCE);
    expect(pagingDragOffset(-100, 2, 3, WIDTH)).toBeCloseTo(-100 * PAGE_EDGE_RESISTANCE);
  });

  it("never drags further than one page", () => {
    expect(pagingDragOffset(-900, 1, 3, WIDTH)).toBe(-WIDTH);
  });
});

describe("pagingSettleDelta", () => {
  it("stays on a short, slow drag", () => {
    expect(pagingSettleDelta(-40, -100, 1, 3, WIDTH)).toBe(0);
  });

  it("turns to the next page on a long drag left and the previous on a long drag right", () => {
    expect(pagingSettleDelta(-150, 0, 1, 3, WIDTH)).toBe(1);
    expect(pagingSettleDelta(150, 0, 1, 3, WIDTH)).toBe(-1);
  });

  it("turns on a quick flick however short", () => {
    expect(pagingSettleDelta(-20, -(PAGE_TURN_VELOCITY + 1), 0, 3, WIDTH)).toBe(1);
  });

  it("keeps the page when the flick goes back against a long drag", () => {
    expect(pagingSettleDelta(-150, PAGE_TURN_VELOCITY + 200, 1, 3, WIDTH)).toBe(0);
  });

  it("does not turn past either end", () => {
    expect(pagingSettleDelta(200, 0, 0, 3, WIDTH)).toBe(0);
    expect(pagingSettleDelta(-200, 0, 2, 3, WIDTH)).toBe(0);
  });

  it("does not turn with a single page", () => {
    expect(pagingSettleDelta(-200, -2000, 0, 1, WIDTH)).toBe(0);
  });
});

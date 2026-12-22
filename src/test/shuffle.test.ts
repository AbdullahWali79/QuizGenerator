import { describe, expect, it } from "vitest";
import { shuffledOrder } from "@/lib/quiz-parse";

describe("shuffledOrder", () => {
  it("contains every question exactly once", () => {
    const order = shuffledOrder(10);
    expect(order.toSorted((a, b) => a - b)).toStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it("changes the order when random picks differ from identity", () => {
    expect(shuffledOrder(3, () => 0)).toStrictEqual([1, 2, 0]);
  });
});

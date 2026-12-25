import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QuizWatermark, watermarkLines } from "@/components/quiz/QuizWatermark";
import { openFeatures, parseLimit } from "@/lib/admin-controls";
import { parseMyPackage } from "@/lib/packages";
import { createResultsPdf } from "@/lib/results-pdf";

describe("super admin controls", () => {
  it("opens the features of the plan", () => {
    expect([...openFeatures("basic", [])]).toEqual([]);
    expect([...openFeatures("pro", [])]).toEqual(["logo", "watermark"]);
    expect(openFeatures("premium", []).size).toBe(8);
    expect(openFeatures(null, []).size).toBe(0);
  });

  it("takes switched-off features away on every plan", () => {
    expect([...openFeatures("pro", ["logo", "ai"])]).toEqual(["watermark"]);
    expect(openFeatures("premium", ["logo", "ai"]).has("ai")).toBe(false);
  });

  it("reads an empty limit as the package's own and refuses bad numbers", () => {
    expect(parseLimit(" ", 0, 100)).toBeNull();
    expect(parseLimit("0", 0, 100)).toBe(0);
    expect(() => parseLimit("0", 1, 100)).toThrow("from 1 to 100");
    expect(() => parseLimit("2.5", 0, 100)).toThrow("whole number");
  });

  it("works before docs/sql/0026 is applied", () => {
    const pkg = parseMyPackage({ plan: "pro", ends_at: null, pending: null, last_rejected: null, logo: "", bank: null });
    expect([pkg.blocked, pkg.hideAppBranding]).toEqual([[], false]);
  });

  it("leaves the student out of the watermark, and draws none without an owner text", () => {
    const { rerender } = render(<QuizWatermark name="Ali" roll="R-1" email="ali@x.com" ownerText="City School" hideStudent />);
    expect(screen.queryByTestId("quiz-watermark")).not.toBeNull();
    expect(watermarkLines(["Ali", "ali@x.com"], "City School", true)).toEqual(["City School"]);
    expect(watermarkLines(["Ali", "ali@x.com"], "City School", false)).toHaveLength(3);
    rerender(<QuizWatermark name="Ali" roll="R-1" email="ali@x.com" hideStudent />);
    expect(screen.queryByTestId("quiz-watermark")).toBeNull();
  });

  it("leaves the app name out of the results PDF", async () => {
    const shown = await createResultsPdf("Quiz", "a@x.com", []);
    const hidden = await createResultsPdf("Quiz", "a@x.com", [], [], [], true);
    expect(shown.output()).toContain("We Connect");
    expect(hidden.output()).not.toContain("We Connect");
  });
});

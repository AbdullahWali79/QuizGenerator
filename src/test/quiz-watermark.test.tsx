import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { QuizWatermark, watermarkBackground } from "@/components/quiz/QuizWatermark";

describe("quiz watermark", () => {
  it("puts the student's name, roll number and email in the tile, escaped", () => {
    const css = decodeURIComponent(watermarkBackground(["A <b> & Co · FA24-1", "a@x.com"]));
    expect(css).toContain("A &lt;b&gt; &amp; Co · FA24-1");
    expect(css).toContain("a@x.com");
  });

  it("never blocks clicks", () => {
    render(<QuizWatermark name="Ali" roll="R-1" email="ali@x.com" />);
    expect(screen.getByTestId("quiz-watermark").className).toContain("pointer-events-none");
  });
});

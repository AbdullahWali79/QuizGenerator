import { render, screen } from "@testing-library/react";
import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";
import { QuizWatermark, watermarkBackground } from "@/components/quiz/QuizWatermark";
import { stampWatermark, stampWatermarkImage } from "@/lib/watermark";

describe("quiz watermark", () => {
  it("puts the student's name, roll number and email in the tile, escaped", () => {
    const css = decodeURIComponent(watermarkBackground(["A <b> & Co · FA24-1", "a@x.com"]));
    expect(css).toContain("A &lt;b&gt; &amp; Co · FA24-1");
    expect(css).toContain("a@x.com");
  });

  it("adds the quiz owner's text only when it is set", () => {
    const withOwner = decodeURIComponent(watermarkBackground(["Ali · R-1", "ali@x.com", "City School"]));
    expect(withOwner).toContain("City School");
    expect(withOwner.match(/<tspan/gu)).toHaveLength(3);
    expect(decodeURIComponent(watermarkBackground(["Ali · R-1", "ali@x.com", ""])).match(/<tspan/gu)).toHaveLength(2);
  });

  it("cuts long text without splitting an emoji", () => {
    expect(() => watermarkBackground([`a${"😀".repeat(50)}`])).not.toThrow();
  });

  it("stamps every PDF page, and leaves the PDF alone without a watermark", () => {
    const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const doc = new jsPDF();
    doc.addPage();
    stampWatermark(doc, "");
    expect(doc.output()).not.toMatch(/\/I\d+ Do/u);
    stampWatermarkImage(doc, pixel);
    expect(doc.output().match(/\/I\d+ Do/gu)).toHaveLength(2);
  });

  it("never blocks clicks", () => {
    render(<QuizWatermark name="Ali" roll="R-1" email="ali@x.com" />);
    expect(screen.getByTestId("quiz-watermark").className).toContain("pointer-events-none");
  });
});

import type { ReactElement } from "react";

function escapeXml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;").replaceAll("'", "&apos;");
}

// Tiled, slightly rotated text with the student's own identity. It cannot stop a phone camera, but a photo of the
// screen that is shared with a friend names whoever took it.
export function watermarkBackground(lines: ReadonlyArray<string>): string {
  const text = lines.flatMap((line) => (line.trim() === "" ? [] : [escapeXml(Array.from(line).slice(0, 40).join(""))]))
    .map((line, i) => `<tspan x="160" dy="${i === 0 ? 0 : 16}">${line}</tspan>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><text transform="rotate(-24 160 100)" x="160" y="92" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="600" fill="rgb(120,120,120)" fill-opacity="0.2">${text}</text></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

export function watermarkLines(student: ReadonlyArray<string>, ownerText: string, hideStudent: boolean): Array<string> {
  return hideStudent ? [ownerText] : [...student, ownerText];
}

// `ownerText` is the quiz owner's own watermark (Pro package), added under the student's identity.
// The super admin can switch the identity off for one admin's quizzes (`hideStudent`).
export function QuizWatermark({ name, roll, email, ownerText = "", hideStudent = false }: { name: string; roll: string; email: string; ownerText?: string; hideStudent?: boolean }): ReactElement | null {
  if (hideStudent && ownerText === "") {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      data-testid="quiz-watermark"
      className="pointer-events-none fixed inset-0 z-[60] select-none"
      style={{ backgroundImage: watermarkBackground(watermarkLines([`${name} · ${roll}`, email], ownerText, hideStudent)), backgroundRepeat: "repeat" }}
    />
  );
}

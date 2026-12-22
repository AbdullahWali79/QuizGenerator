import type { jsPDF } from "jspdf";
import { getNeon } from "@/integrations/neon/client";

// Must match public.set_admin_watermark() in docs/sql/0023_admin_watermark.sql.
export const MAX_WATERMARK_LENGTH = 40;

// The quiz owner's watermark text; "" when they set none or have no open Pro package.
export async function fetchQuizWatermark(quizId: string): Promise<string> {
  const { data, error } = await getNeon().rpc("quiz_watermark", { p_quiz_id: quizId });
  if (error !== null) {
    // The function does not exist until docs/sql/0023 is applied.
    if (error.code === "PGRST202") {
      return "";
    }
    throw new Error(error.message);
  }
  return data ?? "";
}

function font(px: number): string {
  return `bold ${px}px sans-serif`;
}

// Drawn as an image because the built-in PDF fonts cannot show Urdu.
export function watermarkImage(text: string): string {
  const size = 1200;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Could not draw the watermark.");
  }
  context.font = font(100);
  const width = Math.max(1, context.measureText(text).width);
  context.font = font(Math.min(160, Math.floor((100 * size * 0.95) / width)));
  context.fillStyle = "rgba(110, 110, 110, 0.16)";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.translate(size / 2, size / 2);
  context.rotate(-Math.PI / 4);
  context.fillText(text, 0, 0);
  return canvas.toDataURL("image/png");
}

export function stampWatermarkImage(doc: jsPDF, image: string): void {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const side = width - 10;
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.addImage(image, "PNG", (width - side) / 2, (height - side) / 2, side, side, "watermark", "FAST");
  }
}

export function stampWatermark(doc: jsPDF, text: string): void {
  if (text !== "") {
    stampWatermarkImage(doc, watermarkImage(text));
  }
}

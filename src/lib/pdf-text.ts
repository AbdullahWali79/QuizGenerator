import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { MAX_NOTES_LENGTH } from "./ai-questions";

// Enough pages to fill the notes; the rest of a whole book is never read.
const MAX_PAGES = 60;

// Reads a PDF's text in the browser; the file itself is never uploaded.
export async function readPdfText(file: File): Promise<{ text: string; cut: boolean }> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error("Choose a PDF smaller than 20 MB");
  }
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise;
    const pages = await Promise.all(Array.from({ length: Math.min(pdf.numPages, MAX_PAGES) }, async (_, index) => {
      const page = await pdf.getPage(index + 1);
      const content = await page.getTextContent();
      return content.items.map((item) => ("str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : "")).join("");
    }));
    const clean = pages.join("\n").trim();
    if (clean.length < 40) {
      throw new Error("This PDF has no readable text. It may be scanned pictures; paste the text instead.");
    }
    return { text: clean.slice(0, MAX_NOTES_LENGTH), cut: clean.length > MAX_NOTES_LENGTH || pdf.numPages > MAX_PAGES };
  } finally {
    await task.destroy();
  }
}

import { jsPDF } from "jspdf";

export interface CertificateInfo {
  student: string;
  roll: string;
  quiz: string;
  marks: number;
  maxMarks: number;
  submittedAt: string;
  issuer: string;
}

export function passesCertificate(marks: number, maxMarks: number, percent: number | null): boolean {
  return percent !== null && maxMarks > 0 && marks * 100 >= percent * maxMarks;
}

const WIDTH = 1754;
const HEIGHT = 1240;
const BLUE = "#0b4fd8";
const INK = "#1f2937";
const GREY = "#6b7280";

function loadLogo(source: string): Promise<HTMLImageElement | null> {
  if (source === "") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const image = new Image();
    image.addEventListener("load", () => { resolve(image); });
    // A certificate without the logo is better than none.
    image.addEventListener("error", () => { resolve(null); });
    image.src = source;
  });
}

function centered(context: CanvasRenderingContext2D, text: string, y: number, size: number, color: string, weight = "normal"): void {
  const family = "Georgia, 'Noto Nastaliq Urdu', serif";
  context.font = `${weight} ${size}px ${family}`;
  const width = context.measureText(text).width;
  const limit = WIDTH - 320;
  if (width > limit) {
    context.font = `${weight} ${Math.max(20, Math.floor((size * limit) / width))}px ${family}`;
  }
  context.fillStyle = color;
  context.fillText(text, WIDTH / 2, y, limit);
}

// Drawn on a canvas because the built-in PDF fonts cannot show Urdu names.
export function drawCertificate(info: CertificateInfo, logo: HTMLImageElement | null): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("Could not draw the certificate.");
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.strokeStyle = BLUE;
  context.lineWidth = 14;
  context.strokeRect(50, 50, WIDTH - 100, HEIGHT - 100);
  context.lineWidth = 3;
  context.strokeRect(76, 76, WIDTH - 152, HEIGHT - 152);
  context.textAlign = "center";
  context.textBaseline = "middle";
  if (logo !== null && logo.width > 0 && logo.height > 0) {
    const scale = Math.min(320 / logo.width, 150 / logo.height);
    context.drawImage(logo, (WIDTH - logo.width * scale) / 2, 120 + (150 - logo.height * scale) / 2, logo.width * scale, logo.height * scale);
  }
  const percent = Math.round((info.marks / info.maxMarks) * 100);
  centered(context, "Certificate of Achievement", 350, 84, BLUE, "bold");
  centered(context, "This certificate is awarded to", 450, 34, GREY);
  centered(context, info.student, 550, 76, INK, "bold");
  centered(context, `Roll No: ${info.roll}`, 630, 32, GREY);
  centered(context, "for passing the quiz", 715, 34, GREY);
  centered(context, info.quiz, 795, 52, INK, "bold");
  centered(context, `Marks: ${info.marks} / ${info.maxMarks} (${percent}%)`, 885, 38, BLUE, "bold");
  context.fillStyle = GREY;
  context.fillRect(WIDTH / 2 - 260, 1025, 520, 2);
  centered(context, info.issuer === "" ? "Teacher" : info.issuer, 990, 36, INK);
  centered(context, new Date(info.submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), 1060, 30, GREY);
  return canvas;
}

export async function downloadCertificates(infos: ReadonlyArray<CertificateInfo>, logoSource: string, filename: string): Promise<void> {
  const logo = await loadLogo(logoSource);
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  infos.forEach((info, index) => {
    if (index > 0) {
      doc.addPage();
    }
    doc.addImage(drawCertificate(info, logo).toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 297, 210, `certificate-${index}`, "FAST");
  });
  const safe = filename.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-+|-+$/gu, "").toLowerCase();
  doc.save(`certificate-${safe === "" ? "quiz" : safe}.pdf`);
}

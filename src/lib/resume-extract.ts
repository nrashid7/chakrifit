// Browser-side resume text extraction. PDF via pdfjs-dist, DOCX via mammoth.
import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
export const MAX_RESUME_TEXT_CHARS = 50_000;
const MAX_PDF_PAGES = 40;
const SUPPORTED_EXTENSIONS = [".pdf", ".docx", ".txt"] as const;

export function validateResumeFile(file: File) {
  const name = file.name.toLowerCase();
  if (!SUPPORTED_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    throw new Error("Choose a PDF, DOCX, or TXT resume.");
  }
  if (file.size <= 0) throw new Error("The selected file is empty.");
  if (file.size > MAX_RESUME_BYTES) {
    throw new Error("Choose a resume smaller than 10 MB.");
  }
}

export function resumeStoragePath(userId: string, file: File): string {
  validateResumeFile(file);
  const extension = SUPPORTED_EXTENSIONS.find((item) => file.name.toLowerCase().endsWith(item))!;
  const baseName =
    file.name
      .slice(0, -extension.length)
      .replace(/[^\w.-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "resume";
  return `${userId}/${Date.now()}-${baseName}${extension}`;
}

export async function extractResumeText(file: File): Promise<string> {
  validateResumeFile(file);
  const name = file.name.toLowerCase();
  let text: string;
  if (name.endsWith(".pdf")) text = await extractPdf(file);
  else if (name.endsWith(".docx")) text = await extractDocx(file);
  else text = await file.text();
  if (text.length > MAX_RESUME_TEXT_CHARS) {
    return text.slice(0, MAX_RESUME_TEXT_CHARS);
  }
  return text;
}

async function extractPdf(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buf });
  const pdf = await loadingTask.promise;
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`Resume PDFs can contain at most ${MAX_PDF_PAGES} pages.`);
    }
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.map((it) => ("str" in it ? it.str : "")).filter(Boolean);
      text += strings.join(" ") + "\n\n";
    }
    return text.trim();
  } finally {
    await loadingTask.destroy();
  }
}

async function extractDocx(file: File): Promise<string> {
  // mammoth ships a browser build but no types for the subpath
  const mammoth = (await import("mammoth/mammoth.browser")) as {
    extractRawText: (opts: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
  };
  const buf = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer: buf });
  return (result.value ?? "").trim();
}

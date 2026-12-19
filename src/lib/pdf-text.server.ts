import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const MAX_PDF_BYTES = Math.min(
  30 * 1024 * 1024,
  Math.max(1 * 1024 * 1024, Number(process.env.PDF_TEXT_MAX_BYTES) || 15 * 1024 * 1024),
);
const MAX_PDF_PAGES = Math.min(80, Math.max(1, Number(process.env.PDF_TEXT_MAX_PAGES) || 30));
const MIN_USABLE_TEXT_CHARS = 300;
const PDF_FETCH_TIMEOUT_MS = Math.min(
  120_000,
  Math.max(10_000, Number(process.env.PDF_TEXT_FETCH_TIMEOUT_MS) || 60_000),
);

function isTrustedTeletalkHost(hostname: string): boolean {
  return hostname === "alljobs.teletalk.com.bd" || hostname.endsWith(".teletalk.com.bd");
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

async function downloadPdf(pdfUrl: string): Promise<Uint8Array> {
  const initialUrl = new URL(pdfUrl);
  if (initialUrl.protocol !== "https:" || !isTrustedTeletalkHost(initialUrl.hostname)) {
    throw new Error("Only official Teletalk HTTPS PDFs can be parsed.");
  }

  const response = await fetch(initialUrl, {
    headers: { Accept: "application/pdf" },
    redirect: "follow",
    signal: AbortSignal.timeout(PDF_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`PDF download returned HTTP ${response.status}.`);

  const finalUrl = new URL(response.url || initialUrl.toString());
  if (finalUrl.protocol !== "https:" || !isTrustedTeletalkHost(finalUrl.hostname)) {
    throw new Error("PDF download redirected outside Teletalk.");
  }

  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_PDF_BYTES) {
    throw new Error("Official PDF exceeds the configured size limit.");
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error("Official PDF exceeds the configured size limit.");
  }
  if (!hasPdfSignature(bytes)) throw new Error("Downloaded file is not a PDF.");
  return bytes;
}

export async function extractEmbeddedPdfText(pdfUrl: string): Promise<string> {
  const bytes = await downloadPdf(pdfUrl);
  const loadingTask = getDocument({
    data: bytes,
    disableFontFace: true,
    useSystemFonts: true,
    verbosity: 0,
  });

  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`Official PDF has ${pdf.numPages} pages; limit is ${MAX_PDF_PAGES}.`);
    }

    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        let pageText = "";
        for (const item of content.items) {
          if (!("str" in item)) continue;
          pageText += item.str;
          pageText += item.hasEOL ? "\n" : " ";
        }
        pages.push(pageText.replace(/[ \t]+/g, " ").trim());
      } finally {
        page.cleanup();
      }
    }

    const text = pages
      .filter(Boolean)
      .join("\n\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (text.length < MIN_USABLE_TEXT_CHARS) {
      throw new Error("PDF has no usable embedded text; OCR fallback is required.");
    }
    return text;
  } finally {
    await loadingTask.destroy();
  }
}

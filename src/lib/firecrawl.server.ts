const FIRECRAWL_SCRAPE_URL = "https://api.firecrawl.dev/v2/scrape";
const FIRECRAWL_TIMEOUT_MS = 120_000;

function maxFirecrawlPages(): number {
  return Math.min(30, Math.max(1, Number(process.env.FIRECRAWL_MAX_PDF_PAGES) || 8));
}

function errorCode(body: unknown): string {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "request_failed";
  const record = body as Record<string, unknown>;
  if (typeof record.error === "string" && record.error.trim()) return record.error.trim();
  if (typeof record.code === "string" && record.code.trim()) return record.code.trim();
  return "request_failed";
}

export async function extractPdfTextWithFirecrawl(pdfUrl: string): Promise<string | null> {
  const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (!apiKey) return null;

  let response: Response;
  try {
    response = await fetch(FIRECRAWL_SCRAPE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        url: pdfUrl,
        formats: ["markdown"],
        parsers: [{ type: "pdf", maxPages: maxFirecrawlPages() }],
        onlyMainContent: false,
        maxAge: 604_800_000,
      }),
      signal: AbortSignal.timeout(FIRECRAWL_TIMEOUT_MS),
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === "TimeoutError";
    throw new Error(
      timeout ? "Firecrawl PDF parsing timed out." : "Firecrawl could not be reached.",
    );
  }

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new Error(`Firecrawl PDF parsing failed (${response.status} ${errorCode(body)}).`);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Firecrawl returned an unreadable response.");
  }

  const payload = body as {
    success?: boolean;
    data?: {
      markdown?: unknown;
      metadata?: { statusCode?: unknown };
    };
  };
  if (payload.success !== true) throw new Error("Firecrawl did not complete the scrape.");
  const pageStatus =
    typeof payload.data?.metadata?.statusCode === "number" ? payload.data.metadata.statusCode : 200;
  if (pageStatus < 200 || (pageStatus >= 300 && pageStatus !== 304)) {
    throw new Error(`Firecrawl could not load the PDF (HTTP ${pageStatus}).`);
  }
  if (typeof payload.data?.markdown !== "string" || payload.data.markdown.trim().length < 300) {
    throw new Error("Firecrawl returned too little text from the PDF.");
  }
  return payload.data.markdown.trim();
}

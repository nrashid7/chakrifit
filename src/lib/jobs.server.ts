import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  asRecord,
  enrichmentMethod,
  normalizeParsedPdf,
  numberOrNull,
  requirementsStatus,
  stringArray,
  stringOrNull,
  type ExtractionAudit,
  type ParsedPdfRequirements,
  type RequirementsStatus,
} from "./circular-requirements";
import { extractCircularRequirementsDeterministically } from "./circular-rules";
import { extractPdfTextWithFirecrawl } from "./firecrawl.server";
import { extractJobRequirementsWithLandmark } from "./landmark.server";
import { extractEmbeddedPdfText } from "./pdf-text.server";

export { asRecord, enrichmentMethod, numberOrNull, requirementsStatus, stringArray, stringOrNull };
export type { ParsedPdfRequirements, RequirementsStatus };

const API_BASE = "https://alljobs.teletalk.com.bd/api/v1";
const MEDIA_BASE = "https://alljobs.teletalk.com.bd/media";
const SITE_BASE = "https://alljobs.teletalk.com.bd";
const DEFAULT_PDF_ENRICHMENTS_PER_RUN = 8;
const MAX_PDF_ENRICHMENTS_PER_RUN = 20;
const QUICK_DEFAULT_LIMIT = 8;
const QUICK_MAX_LIMIT = 30;
const TELETALK_PAGE_SIZE = 20;
const FULL_CRAWL_MAX_PAGES = 100;
const CRAWL_ENRICHMENT_BUDGET_MS = Math.min(
  900_000,
  Math.max(30_000, Number(process.env.CRAWL_ENRICHMENT_BUDGET_MS) || 180_000),
);

export type CrawlMode = "quick" | "full";

export type CrawlGovernmentJobsOptions = {
  limit?: number;
  mode?: CrawlMode;
  triggeredBy?: string;
};

type CrawlError = { url: string; error: string };

type ExistingJob = {
  external_job_id: string | null;
  parsed_json: unknown;
  education_requirements: unknown;
  experience_requirements: unknown;
  salary: string | null;
  age_limit: unknown;
};

type MistralRequestContext = {
  pdfUrl?: string | null;
  jobId?: string | number | null;
  jobTitle?: string | null;
  organization?: string | null;
  advertisementNo?: string | null;
  vacancy?: string | null;
  deadline?: string | null;
};

export async function listJobsFromDb() {
  const { data, error } = await supabaseAdmin
    .from("jobs")
    .select("*")
    .order("deadline", { ascending: true, nullsFirst: false })
    .limit(500);
  if (error) throw new Error(error.message);
  return { jobs: data ?? [] };
}

export async function getJobFromDb(id: string) {
  const { data: job, error } = await supabaseAdmin
    .from("jobs")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { job };
}

// ---------- Teletalk API client ----------

type TeletalkOrg = {
  id: number;
  name: string;
  name_bn?: string;
  short_name?: string;
  website?: string;
};

type TeletalkListJob = {
  id: number;
  job_title: string;
  job_title_bn?: string;
  job_id: string;
  application_site?: string;
  vacancy?: string;
  published_date?: string;
  deadline_date?: string;
  organization_id: number;
  created_at?: string;
  job_utilities_govtorganization?: TeletalkOrg;
};

type TeletalkDetail = TeletalkListJob & {
  min_age?: number;
  max_age?: number;
  advertisement_file?: string | null;
  advertisement_no?: string | null;
  advertisement_published_date?: string | null;
  job_source?: string | null;
};

const TELETALK_TIMEOUT_MS = 15_000;
const MISTRAL_TIMEOUT_MS = Number(process.env.MISTRAL_TIMEOUT_MS) || 120_000;

export async function fetchTeletalkJobList(
  page: number,
  limit: number,
): Promise<{ govtJobs: TeletalkListJob[]; count: number }> {
  const url = `${API_BASE}/govt-jobs/list?page=${page}&limit=${limit}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TELETALK_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Teletalk list ${res.status}`);
  const json = (await res.json()) as { govtJobs?: TeletalkListJob[]; count?: number };
  return { govtJobs: json.govtJobs ?? [], count: json.count ?? 0 };
}

export async function fetchTeletalkJobDetail(id: string | number): Promise<TeletalkDetail | null> {
  const url = `${API_BASE}/govt-jobs/public-details?id=${id}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TELETALK_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { details?: TeletalkDetail };
  return json.details ?? null;
}

export function resolveTeletalkMediaUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const trustedHost =
        url.hostname === "alljobs.teletalk.com.bd" || url.hostname.endsWith(".teletalk.com.bd");
      return url.protocol === "https:" && trustedHost ? url.toString() : null;
    } catch {
      return null;
    }
  }

  const encodedPath = trimmed
    .replace(/^\/+/, "")
    .split("/")
    .map((part) => {
      try {
        return encodeURIComponent(decodeURIComponent(part));
      } catch {
        return encodeURIComponent(part);
      }
    })
    .join("/");

  if (trimmed.startsWith("/media/")) {
    return `${SITE_BASE}/${encodedPath}`;
  }
  return `${MEDIA_BASE}/${encodedPath}`;
}

function buildCircularUrl(detail: TeletalkDetail): string {
  return (
    resolveTeletalkMediaUrl(detail.advertisement_file) ??
    `${SITE_BASE}/jobs/government/${detail.organization_id}?jobId=${detail.job_id}`
  );
}

function toIsoDate(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

export function extractJsonObject(text: string): unknown {
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return JSON.parse(unfenced.slice(start, end + 1));
}

async function postMistral(path: string, body: unknown, apiKey: string) {
  let res: Response;
  try {
    res = await fetch(`https://api.mistral.ai/v1/${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(MISTRAL_TIMEOUT_MS),
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    throw new Error(
      isTimeout ? `Mistral ${path} timed out` : `Mistral ${path} could not be reached`,
    );
  }
  if (!res.ok) {
    const responseText = await res.text();
    throw new Error(`Mistral ${path} ${res.status}: ${responseText.slice(0, 300)}`);
  }
  return res.json();
}

export function selectRelevantCircularText(
  fullText: string,
  context: Pick<MistralRequestContext, "jobTitle">,
  maxChars = 50_000,
): string {
  if (fullText.length <= maxChars) return fullText;
  const title = (context.jobTitle ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const normalizedText = fullText.toLowerCase();
  const index = title ? normalizedText.indexOf(title) : -1;
  if (index < 0) return fullText.slice(0, maxChars);

  const headerSize = Math.min(8_000, Math.floor(maxChars / 5));
  const header = fullText.slice(0, headerSize);
  const windowSize = maxChars - header.length - 64;
  const preferredStart = index - Math.floor(windowSize * 0.3);
  const start = Math.max(0, Math.min(preferredStart, fullText.length - windowSize));
  return `${header}\n\n--- TARGET POST SECTION ---\n\n${fullText.slice(start, start + windowSize)}`;
}

async function parseCircularTextWithMistral(
  extractionText: string,
  fullText: string,
  context: Omit<MistralRequestContext, "pdfUrl">,
  apiKey: string,
): Promise<ParsedPdfRequirements | null> {
  const prompt = `You are extracting requirements for ONE specific post only.

Post title: ${context.jobTitle ?? "null"}
Organization: ${context.organization ?? "null"}
Advertisement No: ${context.advertisementNo ?? "null"}
Vacancy: ${context.vacancy ?? "null"}
Deadline: ${context.deadline ?? "null"}

This circular PDF may list multiple posts. Find the section/row for this exact post title. Do NOT merge requirements from other posts. If you cannot find this exact post, set requirements_status to "partial" and explain in parse_notes.

Extract job requirements from this Bangladesh government job circular text. Return ONLY valid JSON:
{
  "matched_post_title": "string or null",
  "post_match_confidence": 0.95,
  "required_degrees": ["degree level only e.g. BSc, MSc, SSC, HSC, Diploma"],
  "required_subjects": ["discipline/major only e.g. Computer Science, Accounting"],
  "minimum_gpa_or_class": "string or null e.g. minimum GPA 2.5 or Second Class",
  "education_notes": "string or null for any extra education conditions",
  "min_experience_years": null,
  "experience_notes": "string or null",
  "preferred_skills": [],
  "salary_scale": "grade and pay range as string e.g. Grade-13, 11000-26590 BDT",
  "grade": "string or null e.g. Grade-13",
  "quota_info": "string or null",
  "district_restrictions": "string or null",
  "gender_restrictions": "string or null",
  "min_age": null,
  "max_age": null,
  "age_cutoff_date": "string or null e.g. must be under 30 as of 01 June 2025",
  "age_relaxation": "string or null e.g. up to 32 for freedom fighters' children",
  "vacancy": "vacancy count as string or null",
  "application_fee": "application fee as string or null",
  "application_start": "string or null YYYY-MM-DD",
  "application_deadline": "string or null YYYY-MM-DD",
  "application_url": "string or null",
  "selection_process": "string or null e.g. written test + viva",
  "documents_required": [],
  "special_conditions": [],
  "confidence_score": 0.0,
  "requirements_status": "parsed",
  "parse_notes": "short note if fields are unclear"
}
Rules:
- required_degrees must contain ONLY degree level names, such as BSc, MSc, SSC, HSC, Diploma, Bachelor, Master, MBA, BBA.
- required_degrees must never include subject names.
- required_subjects must contain ONLY discipline/major names, such as Computer Science, Accounting, Economics, Mathematics.
- required_subjects must never include degree prefixes.
- Handle both Bangla and English.
- If a field is not mentioned, use null or empty array.
- Do not guess.
- Do not include markdown.
- Do not include explanation outside the JSON object.

Circular text (search the entire circular for the exact post before extracting):
${extractionText}`;

  const model = process.env.MISTRAL_EXTRACTION_MODEL || "mistral-medium-latest";
  const chatData = (await postMistral(
    "chat/completions",
    {
      model,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
    },
    apiKey,
  )) as { choices?: Array<{ message?: { content?: string } }> };

  const content = chatData.choices?.[0]?.message?.content ?? "";
  const parsed = extractJsonObject(content);
  if (!parsed) return null;
  const audit: ExtractionAudit = {
    provider: "mistral",
    model,
    model_release: null,
    request_id: null,
    models_request_id: null,
    usage: null,
  };
  return normalizeParsedPdf(
    {
      ...asRecord(parsed),
      extraction_provider: "mistral",
      extraction_audit: audit,
      text_source: "mistral",
    },
    fullText,
  );
}

async function ocrPdfWithMistral(pdfUrl: string, apiKey: string): Promise<string> {
  const ocrData = (await postMistral(
    "ocr",
    {
      model: "mistral-ocr-latest",
      document: { type: "document_url", document_url: pdfUrl },
    },
    apiKey,
  )) as {
    pages?: Array<{ markdown?: string }>;
  };
  return (
    ocrData.pages
      ?.map((page) => page.markdown)
      .filter(Boolean)
      .join("\n\n") ?? ""
  );
}

export async function parseCircularPdf(
  pdfUrl: string,
  context: Omit<MistralRequestContext, "pdfUrl"> = {},
): Promise<ParsedPdfRequirements | null> {
  const extractionProvider = process.env.EXTRACTION_PROVIDER?.trim().toLowerCase() || "rules";
  const ocrProvider = process.env.OCR_PROVIDER?.trim().toLowerCase();
  const mistralKey = process.env.MISTRAL_API_KEY?.trim();
  let fullText = "";
  let textSource: "pdfjs" | "firecrawl" | "mistral" = "pdfjs";
  const extractionErrors: string[] = [];

  try {
    fullText = await extractEmbeddedPdfText(pdfUrl);
  } catch (error) {
    extractionErrors.push(error instanceof Error ? error.message : String(error));
  }

  if (fullText.length < 300) {
    if (!process.env.FIRECRAWL_API_KEY?.trim()) {
      extractionErrors.push(
        "Scanned PDF OCR fallback is not configured. Set FIRECRAWL_API_KEY to enable it.",
      );
    }
    try {
      const firecrawlText = await extractPdfTextWithFirecrawl(pdfUrl);
      if (firecrawlText) {
        fullText = firecrawlText;
        textSource = "firecrawl";
      }
    } catch (error) {
      extractionErrors.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (
    fullText.length < 300 &&
    mistralKey &&
    (ocrProvider === "mistral" || extractionProvider === "mistral")
  ) {
    try {
      fullText = await ocrPdfWithMistral(pdfUrl, mistralKey);
      textSource = "mistral";
    } catch (error) {
      extractionErrors.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (fullText.length < 300) {
    throw new Error(
      `No usable text could be extracted from the circular PDF${extractionErrors.length ? `: ${extractionErrors.join(" | ")}` : ""}`,
    );
  }

  const extractionText = selectRelevantCircularText(fullText, context);
  if (extractionProvider === "landmark" && process.env.LANDMARK_API_KEY?.trim()) {
    const parsed = await extractJobRequirementsWithLandmark(extractionText, context);
    return {
      ...parsed,
      text_source: textSource,
      ocr_text_excerpt: fullText.slice(0, 1000) || null,
    };
  }

  if (extractionProvider === "mistral" && mistralKey) {
    const parsed = await parseCircularTextWithMistral(
      extractionText,
      fullText,
      context,
      mistralKey,
    );
    return parsed ? { ...parsed, text_source: textSource } : null;
  }

  return {
    ...extractCircularRequirementsDeterministically(extractionText, context),
    text_source: textSource,
    ocr_text_excerpt: fullText.slice(0, 1000) || null,
  };
}

function shouldSkipOcr(existing: ExistingJob | undefined, pdfUrl: string | null): boolean {
  if (!existing || !pdfUrl) return false;
  const parsedJson = asRecord(existing.parsed_json);
  const llm = asRecord(parsedJson.llm);
  const confidence = numberOrNull(llm.post_match_confidence);
  return (
    parsedJson.circular_pdf_url === pdfUrl &&
    parsedJson.requirements_status === "parsed" &&
    (confidence == null || confidence >= 0.8)
  );
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withResolvedAdvertisementFile(detail: TeletalkDetail, pdfUrl: string | null) {
  return {
    ...detail,
    advertisement_file: pdfUrl ?? detail.advertisement_file ?? null,
  };
}

export function buildJobDescription({
  advertisementNo,
  parsed,
  apiVacancy,
}: {
  advertisementNo?: string | null;
  parsed: ParsedPdfRequirements | null;
  apiVacancy?: string | null;
}) {
  return (
    [
      advertisementNo && `Advertisement: ${advertisementNo}`,
      (parsed?.vacancy || apiVacancy) && `Vacancy: ${parsed?.vacancy || apiVacancy}`,
      (parsed?.grade || parsed?.salary_scale) &&
        `Grade/pay scale: ${[parsed?.grade, parsed?.salary_scale].filter(Boolean).join(", ")}`,
      parsed?.application_fee && `Application fee: ${parsed.application_fee}`,
      parsed?.application_start && `Application starts: ${parsed.application_start}`,
      parsed?.application_deadline && `Application deadline: ${parsed.application_deadline}`,
      parsed?.age_cutoff_date && `Age cutoff date: ${parsed.age_cutoff_date}`,
      parsed?.age_relaxation && `Age relaxation: ${parsed.age_relaxation}`,
      parsed?.quota_info && `Quota: ${parsed.quota_info}`,
      parsed?.district_restrictions && `District restrictions: ${parsed.district_restrictions}`,
      parsed?.gender_restrictions && `Gender restrictions: ${parsed.gender_restrictions}`,
      parsed?.selection_process && `Selection process: ${parsed.selection_process}`,
      parsed?.parse_notes && `Parse notes: ${parsed.parse_notes}`,
    ]
      .filter(Boolean)
      .join("\n") || null
  );
}

function buildCrawlProgressMessage({
  discovered,
  processed,
  total,
  ocrAttempts,
  enriched,
  skippedEnrichment,
}: {
  discovered: number;
  processed: number;
  total: number;
  ocrAttempts: number;
  enriched: number;
  skippedEnrichment: number;
}) {
  return [
    `Discovered ${discovered} jobs`,
    `API processed ${processed} / ${total}`,
    `OCR attempts ${ocrAttempts}`,
    `Enriched ${enriched}`,
    `Skipped enrichment ${skippedEnrichment}`,
  ].join(" · ");
}

async function discoverTeletalkJobs({
  mode,
  limit,
  isCancelled,
}: {
  mode: CrawlMode;
  limit: number;
  isCancelled: () => Promise<boolean>;
}): Promise<{ listed: TeletalkListJob[]; totalCount: number; discoveryError: CrawlError | null }> {
  let listed: TeletalkListJob[] = [];
  let totalCount = 0;
  let discoveryError: CrawlError | null = null;
  const seenIds = new Set<number>();

  try {
    let page = 1;
    const maxPages = mode === "full" ? FULL_CRAWL_MAX_PAGES : 5;

    while (page <= maxPages) {
      if (mode === "full" && (await isCancelled())) break;

      const { govtJobs, count } = await fetchTeletalkJobList(page, TELETALK_PAGE_SIZE);
      totalCount = count;

      if (govtJobs.length === 0) break;

      for (const job of govtJobs) {
        if (seenIds.has(job.id)) continue;
        seenIds.add(job.id);
        listed.push(job);
      }

      if (mode === "quick" && listed.length >= limit) break;
      if (mode === "full" && listed.length >= count) break;

      page += 1;
    }
  } catch (error) {
    discoveryError = {
      url: `${API_BASE}/govt-jobs/list`,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  if (mode === "quick") {
    listed = listed.slice(0, limit);
  }

  return { listed, totalCount, discoveryError };
}

/**
 * Crawl government jobs directly from the Teletalk public API and enrich the
 * official Teletalk PDF with free embedded-text extraction and built-in rules.
 *
 * Inserts a `crawl_runs` row with status='running' up front and updates it
 * after each job so the dashboard can poll live progress. Honors cooperative
 * cancellation: if the row's status becomes 'cancelled' mid-run, the loop
 * stops and partial progress is preserved.
 */
export async function crawlGovernmentJobs(
  options: CrawlGovernmentJobsOptions | number,
  legacyTriggeredBy?: string,
) {
  const opts: CrawlGovernmentJobsOptions =
    typeof options === "number"
      ? { limit: options, mode: "quick", triggeredBy: legacyTriggeredBy }
      : { mode: "quick", ...options };

  const mode = opts.mode ?? "quick";
  const limit =
    mode === "quick"
      ? Math.min(QUICK_MAX_LIMIT, Math.max(1, opts.limit ?? QUICK_DEFAULT_LIMIT))
      : Number.MAX_SAFE_INTEGER;
  const triggeredBy = opts.triggeredBy ?? legacyTriggeredBy;

  const startedAt = new Date().toISOString();
  const crawlStartedMs = Date.now();
  const errorList: CrawlError[] = [];
  const maxOcr = Math.min(
    MAX_PDF_ENRICHMENTS_PER_RUN,
    Math.max(1, Number(process.env.MAX_PDF_ENRICHMENTS_PER_RUN) || DEFAULT_PDF_ENRICHMENTS_PER_RUN),
  );
  const extractionProvider = process.env.EXTRACTION_PROVIDER?.trim().toLowerCase() || "rules";
  const strategyUsed =
    extractionProvider === "landmark" && process.env.LANDMARK_API_KEY?.trim()
      ? "teletalk_api_landmark"
      : extractionProvider === "mistral" && process.env.MISTRAL_API_KEY?.trim()
        ? "teletalk_api_mistral"
        : process.env.FIRECRAWL_API_KEY?.trim()
          ? "teletalk_api_pdfjs_firecrawl_rules"
          : "teletalk_api_pdfjs_rules";
  let ocrAttempts = 0;
  let enriched = 0;
  let skippedEnrichment = 0;

  // 1. Create the run row immediately so the dashboard can subscribe to it.
  const { data: runInsert, error: insertError } = await supabaseAdmin
    .from("crawl_runs")
    .insert({
      started_at: startedAt,
      status: "running",
      progress_message:
        mode === "full"
          ? "Discovering all active jobs from Teletalk..."
          : "Discovering circulars from Teletalk...",
      triggered_by: triggeredBy ?? null,
    })
    .select("id")
    .maybeSingle();
  if (insertError) throw new Error(insertError.message);
  const runId = runInsert?.id ?? null;

  async function isCancelled(): Promise<boolean> {
    if (!runId) return false;
    const { data } = await supabaseAdmin
      .from("crawl_runs")
      .select("status")
      .eq("id", runId)
      .maybeSingle();
    return data?.status === "cancelled";
  }

  async function updateProgress(fields: Record<string, unknown>) {
    if (!runId) return;
    await supabaseAdmin
      .from("crawl_runs")
      .update(fields as never)
      .eq("id", runId);
  }

  const { listed, totalCount, discoveryError } = await discoverTeletalkJobs({
    mode,
    limit,
    isCancelled,
  });
  if (discoveryError) errorList.push(discoveryError);

  const { data: existing } = await supabaseAdmin
    .from("jobs")
    .select(
      "external_job_id, parsed_json, education_requirements, experience_requirements, salary, age_limit",
    );
  const existingByExternalId = new Map(
    ((existing ?? []) as ExistingJob[])
      .filter((row) => row.external_job_id)
      .map((row) => [row.external_job_id as string, row]),
  );

  // Process never-attempted circulars before retrying failures. Without this,
  // the same first 20 broken PDFs could consume every run's OCR allowance.
  const candidates = [...listed].sort((a, b) => {
    const state = (job: TeletalkListJob) => {
      const row = existingByExternalId.get(`teletalk:${job.id}`);
      const parsedJson = asRecord(row?.parsed_json);
      if (parsedJson.requirements_status === "parsed") return 3;
      if (stringOrNull(parsedJson.last_parse_attempt_at)) return 2;
      return 0;
    };
    return state(a) - state(b);
  });
  const results: { url: string; ok: boolean; error?: string; enriched?: boolean }[] = [];

  await updateProgress({
    discovered: listed.length,
    attempted: 0,
    progress_message: buildCrawlProgressMessage({
      discovered: listed.length,
      processed: 0,
      total: candidates.length,
      ocrAttempts,
      enriched,
      skippedEnrichment,
    }),
  });

  let cancelled = false;

  for (const job of candidates) {
    if (await isCancelled()) {
      cancelled = true;
      break;
    }
    const fallbackUrl = `${SITE_BASE}/jobs/government/${job.organization_id}?jobId=${job.job_id}`;
    let circularUrl = fallbackUrl;
    try {
      const detail = await fetchTeletalkJobDetail(job.id);
      if (!detail) {
        results.push({ url: fallbackUrl, ok: false, error: "Detail not found" });
        await updateProgress({
          attempted: results.length,
          succeeded: results.filter((r) => r.ok).length,
          failed: results.filter((r) => !r.ok).length,
          progress_message: buildCrawlProgressMessage({
            discovered: listed.length,
            processed: results.length,
            total: candidates.length,
            ocrAttempts,
            enriched,
            skippedEnrichment,
          }),
        });
        continue;
      }

      const pdfUrl = resolveTeletalkMediaUrl(detail.advertisement_file);
      circularUrl = buildCircularUrl(detail);
      const externalId = `teletalk:${detail.id}`;
      const existingJob = existingByExternalId.get(externalId);
      let parsed: ParsedPdfRequirements | null = null;
      let enrichmentError: string | null = null;
      let status: RequirementsStatus = "unknown";
      let attemptedOcr = false;

      if (shouldSkipOcr(existingJob, pdfUrl)) {
        skippedEnrichment += 1;
        status = "parsed";
      } else if (
        pdfUrl &&
        ocrAttempts < maxOcr &&
        Date.now() - crawlStartedMs < CRAWL_ENRICHMENT_BUDGET_MS
      ) {
        try {
          await delay(500);
          ocrAttempts += 1;
          attemptedOcr = true;
          parsed = await parseCircularPdf(pdfUrl, {
            jobId: detail.id,
            jobTitle: detail.job_title,
            organization: detail.job_utilities_govtorganization?.name ?? null,
            advertisementNo: detail.advertisement_no ?? null,
            vacancy: detail.vacancy ?? null,
            deadline: detail.deadline_date ?? null,
          });
          status = requirementsStatus(parsed);
          if (parsed && status !== "unknown") enriched += 1;
          if (!parsed || status === "unknown") {
            enrichmentError = "Circular extraction did not find usable requirements";
            errorList.push({ url: pdfUrl, error: enrichmentError });
          }
        } catch (error) {
          enrichmentError = error instanceof Error ? error.message : String(error);
          errorList.push({ url: pdfUrl, error: enrichmentError });
        }
      } else {
        skippedEnrichment += pdfUrl ? 1 : 0;
        enrichmentError = pdfUrl
          ? ocrAttempts >= maxOcr
            ? "Skipped PDF enrichment because the per-run limit was reached"
            : "Skipped PDF enrichment because the crawl time budget was reached"
          : "No official circular PDF found in Teletalk details";
        errorList.push({ url: pdfUrl ?? fallbackUrl, error: enrichmentError });
      }

      const orgName = detail.job_utilities_govtorganization?.name ?? null;
      const previousEducation = asRecord(existingJob?.education_requirements);
      const previousExperience = asRecord(existingJob?.experience_requirements);
      const previousAge = asRecord(existingJob?.age_limit);
      const educationReq = shouldSkipOcr(existingJob, pdfUrl)
        ? {
            required_degrees: stringArray(previousEducation.required_degrees),
            required_subjects: stringArray(previousEducation.required_subjects),
          }
        : {
            required_degrees: parsed?.required_degrees ?? [],
            required_subjects: parsed?.required_subjects ?? [],
          };
      const experienceReq = shouldSkipOcr(existingJob, pdfUrl)
        ? {
            min_experience_years: numberOrNull(previousExperience.min_experience_years),
            preferred_skills: stringArray(previousExperience.preferred_skills),
          }
        : {
            min_experience_years: parsed?.min_experience_years ?? null,
            preferred_skills: parsed?.preferred_skills ?? [],
          };
      const ageLimit = {
        min_age:
          typeof detail.min_age === "number"
            ? detail.min_age
            : (parsed?.min_age ?? numberOrNull(previousAge.min_age)),
        max_age:
          typeof detail.max_age === "number"
            ? detail.max_age
            : (parsed?.max_age ?? numberOrNull(previousAge.max_age)),
      };

      const parsedJson = {
        api: {
          list: job,
          detail: withResolvedAdvertisementFile(detail, pdfUrl),
          advertisement_file: pdfUrl ?? detail.advertisement_file ?? null,
        },
        llm: parsed ?? asRecord(existingJob?.parsed_json).llm ?? null,
        circular_pdf_url: pdfUrl,
        ocr_text_excerpt:
          parsed?.ocr_text_excerpt ?? asRecord(existingJob?.parsed_json).ocr_text_excerpt ?? null,
        requirements_status: status,
        enrichment_method: shouldSkipOcr(existingJob, pdfUrl)
          ? (asRecord(existingJob?.parsed_json).enrichment_method ?? "mistral_ocr")
          : enrichmentMethod(parsed, status),
        enrichment_error: enrichmentError,
        last_parse_attempt_at: attemptedOcr
          ? new Date().toISOString()
          : (asRecord(existingJob?.parsed_json).last_parse_attempt_at ?? null),
        strategy_used: strategyUsed,
      };

      const { error } = await supabaseAdmin.from("jobs").upsert(
        {
          external_job_id: externalId,
          title: detail.job_title,
          organization: orgName,
          description: buildJobDescription({
            advertisementNo: detail.advertisement_no,
            parsed,
            apiVacancy: detail.vacancy,
          }),
          deadline: toIsoDate(detail.deadline_date),
          salary: parsed?.salary_scale ?? existingJob?.salary ?? null,
          age_limit: ageLimit,
          education_requirements: educationReq,
          experience_requirements: experienceReq,
          circular_url: circularUrl,
          source_url: detail.application_site || detail.job_source || circularUrl,
          parsed_json: JSON.parse(JSON.stringify(parsedJson)),
        },
        { onConflict: "external_job_id" },
      );

      if (error) results.push({ url: circularUrl, ok: false, error: error.message });
      else results.push({ url: circularUrl, ok: true, enriched: status !== "unknown" });
    } catch (error) {
      results.push({
        url: circularUrl,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    await updateProgress({
      attempted: results.length,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      progress_message: buildCrawlProgressMessage({
        discovered: listed.length,
        processed: results.length,
        total: candidates.length,
        ocrAttempts,
        enriched,
        skippedEnrichment,
      }),
    });
  }

  const succeeded = results.filter((r) => r.ok).length;
  const failed = results.length - succeeded;
  const errors = [
    ...errorList,
    ...results.filter((r) => !r.ok).map((r) => ({ url: r.url, error: r.error ?? "Unknown" })),
  ];

  const finalStatus = cancelled ? "cancelled" : "completed";
  const finalProgress = buildCrawlProgressMessage({
    discovered: listed.length,
    processed: results.length,
    total: candidates.length,
    ocrAttempts,
    enriched,
    skippedEnrichment,
  });
  await updateProgress({
    status: finalStatus,
    finished_at: new Date().toISOString(),
    discovered: listed.length,
    attempted: results.length,
    succeeded,
    failed,
    errors: [
      ...errors,
      {
        url: "strategy",
        error: JSON.stringify({
          mode,
          enriched,
          ocr_attempts: ocrAttempts,
          skipped_enrichment: skippedEnrichment,
          strategy_used: strategyUsed,
        }),
      },
    ],
    progress_message: cancelled ? `Cancelled · ${finalProgress}` : `Completed · ${finalProgress}`,
  });

  return {
    runId,
    status: finalStatus,
    mode,
    discovered: listed.length,
    attempted: results.length,
    succeeded,
    failed,
    enriched,
    ocr_attempts: ocrAttempts,
    skipped_enrichment: skippedEnrichment,
    strategy_used: strategyUsed,
    results,
  };
}

export async function getLatestCrawlRun() {
  const { data, error } = await supabaseAdmin
    .from("crawl_runs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { run: data };
}

export async function cancelCrawlRunInDb(runId: string) {
  const { data, error } = await supabaseAdmin
    .from("crawl_runs")
    .update({
      status: "cancelled",
      finished_at: new Date().toISOString(),
      progress_message: "Cancelled by admin",
    })
    .eq("id", runId)
    .in("status", ["queued", "running"])
    .select("id, status")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { cancelled: !!data, run: data };
}

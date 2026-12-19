// ChakriFit - daily government-jobs crawler.
//
// Uses the official Teletalk public API for discovery/details and the official
// Teletalk advertisement PDF for free Firecrawl PDF parsing and built-in rules.
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { extractPdfWithFirecrawlAndRules } from "./free-extract.ts";
import { extractJobWithLandmark } from "./landmark.ts";

const API_BASE = "https://alljobs.teletalk.com.bd/api/v1";
const MEDIA_BASE = "https://alljobs.teletalk.com.bd/media";
const SITE_BASE = "https://alljobs.teletalk.com.bd";
const MAX_PER_RUN = 20;
const MAX_LIST_PAGES = 100;
const MAX_PDF_ENRICHMENTS_PER_RUN = Math.min(
  20,
  Math.max(1, Number(Deno.env.get("MAX_PDF_ENRICHMENTS_PER_RUN")) || 8),
);
const CRAWL_ENRICHMENT_BUDGET_MS = Math.min(
  600_000,
  Math.max(30_000, Number(Deno.env.get("CRAWL_ENRICHMENT_BUDGET_MS")) || 120_000),
);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MISTRAL_API_KEY = Deno.env.get("MISTRAL_API_KEY");
const CRON_SECRET = Deno.env.get("CRON_SECRET");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

type MistralDocumentUrlRequest = {
  model: "mistral-ocr-latest";
  document: {
    type: "document_url";
    document_url: string;
  };
};

type MistralRequestContext = {
  pdfUrl?: string | null;
  jobId?: string | number | null;
  jobTitle?: string | null;
  organization?: string | null;
  advertisementNo?: string | null;
};

function resolveTeletalkMediaUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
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
  if (trimmed.startsWith("/media/")) return `${SITE_BASE}/${encodedPath}`;
  return `${MEDIA_BASE}/${encodedPath}`;
}

async function fetchTeletalkJobList(page: number, limit: number) {
  const res = await fetch(`${API_BASE}/govt-jobs/list?page=${page}&limit=${limit}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Teletalk list ${res.status}`);
  const json = await res.json();
  return { govtJobs: json.govtJobs ?? [], count: json.count ?? 0 };
}

async function fetchTeletalkJobDetail(id: string | number) {
  const res = await fetch(`${API_BASE}/govt-jobs/public-details?id=${id}`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;
  const json = await res.json();
  return json.details ?? null;
}

function toIsoDate(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && item.trim())
    .map((s) => s.trim());
}

function extractJsonObject(text: string): unknown {
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return JSON.parse(unfenced.slice(start, end + 1));
}

async function postMistral(path: string, body: unknown, context: MistralRequestContext = {}) {
  if (!MISTRAL_API_KEY) return null;
  const res = await fetch(`https://api.mistral.ai/v1/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${MISTRAL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const responseText = await res.text();
    throw new Error(`Mistral ${path} ${res.status}: ${responseText.slice(0, 300)}`);
  }
  return res.json();
}

function normalizeParsedPdf(value: unknown, ocrText: string) {
  const record = asRecord(value);
  return {
    required_degrees: stringArray(record.required_degrees),
    required_subjects: stringArray(record.required_subjects),
    matched_post_title: stringOrNull(record.matched_post_title),
    post_match_confidence: numberOrNull(record.post_match_confidence),
    minimum_gpa_or_class: stringOrNull(record.minimum_gpa_or_class),
    education_notes: stringOrNull(record.education_notes),
    min_experience_years: numberOrNull(record.min_experience_years),
    experience_notes: stringOrNull(record.experience_notes),
    preferred_skills: stringArray(record.preferred_skills),
    salary_scale: stringOrNull(record.salary_scale),
    grade: stringOrNull(record.grade),
    quota_info: stringOrNull(record.quota_info),
    district_restrictions: stringOrNull(record.district_restrictions),
    gender_restrictions: stringOrNull(record.gender_restrictions),
    min_age: numberOrNull(record.min_age),
    max_age: numberOrNull(record.max_age),
    age_cutoff_date: stringOrNull(record.age_cutoff_date),
    age_relaxation: stringOrNull(record.age_relaxation),
    vacancy: stringOrNull(record.vacancy),
    application_fee: stringOrNull(record.application_fee),
    application_start: stringOrNull(record.application_start),
    application_deadline: stringOrNull(record.application_deadline),
    application_url: stringOrNull(record.application_url),
    selection_process: stringOrNull(record.selection_process),
    documents_required: stringArray(record.documents_required),
    special_conditions: stringArray(record.special_conditions),
    confidence_score: numberOrNull(record.confidence_score),
    parse_notes: stringOrNull(record.parse_notes),
    ocr_text_excerpt: ocrText.slice(0, 1000) || null,
  };
}

function selectRelevantCircularText(
  fullText: string,
  context: MistralRequestContext,
  maxChars = 50_000,
) {
  if (fullText.length <= maxChars) return fullText;
  const title = (context.jobTitle ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  const index = title ? fullText.toLowerCase().indexOf(title) : -1;
  if (index < 0) return fullText.slice(0, maxChars);
  const headerSize = Math.min(8_000, Math.floor(maxChars / 5));
  const header = fullText.slice(0, headerSize);
  const windowSize = maxChars - header.length - 64;
  const preferredStart = index - Math.floor(windowSize * 0.3);
  const start = Math.max(0, Math.min(preferredStart, fullText.length - windowSize));
  return `${header}\n\n--- TARGET POST SECTION ---\n\n${fullText.slice(start, start + windowSize)}`;
}

async function parseCircularPdf(
  pdfUrl: string,
  context: Omit<MistralRequestContext, "pdfUrl"> = {},
  timeoutMs = 120_000,
) {
  const extractionProvider = Deno.env.get("EXTRACTION_PROVIDER")?.trim().toLowerCase() || "rules";
  if (extractionProvider === "rules") {
    return await extractPdfWithFirecrawlAndRules(pdfUrl, context, timeoutMs);
  }

  if (!MISTRAL_API_KEY) return null;

  const requestBody: MistralDocumentUrlRequest = {
    model: "mistral-ocr-latest",
    document: { type: "document_url", document_url: pdfUrl },
  };

  const ocrData = await postMistral("ocr", requestBody, { ...context, pdfUrl });
  const fullText =
    ocrData?.pages
      ?.map((p: any) => p.markdown)
      .filter(Boolean)
      .join("\n\n") ?? "";
  if (fullText.length < 300) throw new Error("Mistral OCR returned too little text");

  const extractionText = selectRelevantCircularText(fullText, context);
  if (extractionProvider === "landmark") {
    const landmarkResult = await extractJobWithLandmark(extractionText, context);
    if (landmarkResult) {
      return {
        ...landmarkResult,
        text_source: "mistral",
        ocr_text_excerpt: fullText.slice(0, 1000) || null,
      };
    }
  }

  const prompt = `You are extracting requirements for ONE specific post only.
Post title: ${context.jobTitle ?? "unknown"}
Job id: ${context.jobId ?? "unknown"}

This circular may contain multiple posts. Find the exact post title and do not combine requirements from other posts. If you cannot match the post, lower confidence and explain in parse_notes.
Extract requirements from this Bangladesh government job circular. Return ONLY valid JSON:
{
  "matched_post_title": "string or null",
  "post_match_confidence": 0.0,
  "required_degrees": ["list degree names in English, e.g. BSc, BBA, SSC, HSC"],
  "required_subjects": ["specific subject/major if mentioned, or empty array"],
  "minimum_gpa_or_class": "string or null",
  "education_notes": "string or null",
  "min_experience_years": null,
  "experience_notes": "string or null",
  "preferred_skills": ["skills if mentioned, or empty array"],
  "salary_scale": "grade and pay range as string e.g. Grade-13, 11000-26590 BDT",
  "grade": "string or null",
  "quota_info": "any district/freedom fighter/quota details as string, or null",
  "district_restrictions": "string or null",
  "gender_restrictions": "string or null",
  "min_age": null,
  "max_age": null,
  "age_cutoff_date": "string or null",
  "age_relaxation": "string or null",
  "vacancy": "vacancy count as string or null",
  "application_fee": "application fee as string or null",
  "application_start": "date or null",
  "application_deadline": "date or null",
  "application_url": "URL or null",
  "selection_process": "string or null",
  "documents_required": [],
  "special_conditions": [],
  "confidence_score": 0.0,
  "parse_notes": "short note if fields are unclear"
}
Rules:
- Handle both Bangla and English.
- If a field is not mentioned, use null or empty array.
- Do not guess.
- Do not include markdown.
- Do not include explanation outside the JSON object.

Circular text:
${extractionText}`;

  const extractionModel = Deno.env.get("MISTRAL_EXTRACTION_MODEL") ?? "mistral-medium-latest";
  const chatData = await postMistral(
    "chat/completions",
    {
      model: extractionModel,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
    },
    { ...context, pdfUrl },
  );
  const content = chatData?.choices?.[0]?.message?.content ?? "";
  const parsed = extractJsonObject(content);
  return parsed
    ? {
        ...normalizeParsedPdf(parsed, fullText),
        extraction_provider: "mistral",
        extraction_audit: {
          provider: "mistral",
          model: extractionModel,
          model_release: null,
          request_id: null,
          models_request_id: null,
          usage: null,
        },
        text_source: "mistral",
      }
    : null;
}

function requirementsStatus(parsed: any): "parsed" | "partial" | "unknown" {
  if (!parsed) return "unknown";
  const hasKeyRequirements =
    parsed.required_degrees.length > 0 ||
    parsed.required_subjects.length > 0 ||
    parsed.min_experience_years != null ||
    parsed.preferred_skills.length > 0 ||
    parsed.min_age != null ||
    parsed.max_age != null;
  if (hasKeyRequirements) {
    return parsed.post_match_confidence != null && parsed.post_match_confidence < 0.5
      ? "partial"
      : "parsed";
  }
  return parsed.salary_scale ||
    parsed.grade ||
    parsed.quota_info ||
    parsed.vacancy ||
    parsed.application_fee ||
    parsed.selection_process ||
    parsed.documents_required?.length ||
    parsed.special_conditions?.length
    ? "partial"
    : "unknown";
}

function shouldSkipOcr(existing: any, pdfUrl: string | null): boolean {
  const parsedJson = asRecord(existing?.parsed_json);
  return (
    !!existing &&
    !!pdfUrl &&
    parsedJson.circular_pdf_url === pdfUrl &&
    parsedJson.requirements_status === "parsed"
  );
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCrawl(limit: number) {
  const startedAt = new Date().toISOString();
  const crawlStartedMs = Date.now();
  const errors: Array<{ url: string; error: string }> = [];
  const extractionProvider = Deno.env.get("EXTRACTION_PROVIDER")?.trim().toLowerCase() || "rules";
  const strategyUsed =
    extractionProvider === "landmark" && Deno.env.get("LANDMARK_API_KEY")
      ? "teletalk_api_landmark"
      : extractionProvider === "mistral" && MISTRAL_API_KEY
        ? "teletalk_api_mistral"
        : Deno.env.get("FIRECRAWL_API_KEY")
          ? "teletalk_api_firecrawl_rules"
          : "teletalk_api_metadata_only";
  const pageSize = Math.min(20, Math.max(5, limit));
  let listed: any[] = [];
  let ocrAttempts = 0;
  let enriched = 0;
  let skippedEnrichment = 0;

  try {
    let page = 1;
    while (page <= MAX_LIST_PAGES) {
      const { govtJobs, count } = await fetchTeletalkJobList(page, pageSize);
      if (govtJobs.length === 0) break;
      listed = listed.concat(govtJobs);
      if (listed.length >= count) break;
      page += 1;
    }
  } catch (e) {
    errors.push({
      url: `${API_BASE}/govt-jobs/list`,
      error: e instanceof Error ? e.message : String(e),
    });
  }

  const { data: existing } = await admin
    .from("jobs")
    .select(
      "external_job_id, parsed_json, education_requirements, experience_requirements, salary, age_limit",
    );
  const existingByExternalId = new Map(
    (existing ?? [])
      .filter((row: any) => row.external_job_id)
      .map((row: any) => [row.external_job_id, row]),
  );

  const priority = (job: any) => {
    const row = existingByExternalId.get(`teletalk:${job.id}`);
    const parsedJson = asRecord(row?.parsed_json);
    if (!row) return 1;
    if (parsedJson.requirements_status === "parsed") return 3;
    if (parsedJson.last_parse_attempt_at) return 2;
    return 1;
  };
  const todo = [...listed].sort((a, b) => priority(a) - priority(b)).slice(0, limit);
  const results: Array<{ url: string; ok: boolean; error?: string }> = [];
  for (const job of todo) {
    const fallbackUrl = `${SITE_BASE}/jobs/government/${job.organization_id}?jobId=${job.job_id}`;
    try {
      const detail = await fetchTeletalkJobDetail(job.id);
      if (!detail) {
        results.push({ url: fallbackUrl, ok: false, error: "Detail not found" });
        continue;
      }
      const externalId = `teletalk:${detail.id}`;
      const pdfUrl = resolveTeletalkMediaUrl(detail.advertisement_file);
      const circularUrl = pdfUrl ?? fallbackUrl;
      const existingJob = existingByExternalId.get(externalId);
      const skipOcr = shouldSkipOcr(existingJob, pdfUrl);
      let parsed = null;
      let enrichmentError = null;
      let attemptedOcr = false;
      let status: "parsed" | "partial" | "unknown" = skipOcr ? "parsed" : "unknown";
      const remainingBudgetMs = CRAWL_ENRICHMENT_BUDGET_MS - (Date.now() - crawlStartedMs);

      if (skipOcr) {
        skippedEnrichment += 1;
      } else if (
        pdfUrl &&
        ocrAttempts < Math.min(MAX_PDF_ENRICHMENTS_PER_RUN, limit) &&
        remainingBudgetMs > 15_000
      ) {
        try {
          await delay(500);
          ocrAttempts += 1;
          attemptedOcr = true;
          parsed = await parseCircularPdf(
            pdfUrl,
            {
              jobId: detail.id,
              jobTitle: detail.job_title,
              organization: detail.job_utilities_govtorganization?.name ?? null,
              advertisementNo: detail.advertisement_no ?? null,
            },
            Math.max(10_000, remainingBudgetMs - 5_000),
          );
          status = requirementsStatus(parsed);
          if (parsed && status !== "unknown") enriched += 1;
        } catch (e) {
          enrichmentError = e instanceof Error ? e.message : String(e);
          errors.push({ url: pdfUrl, error: enrichmentError });
        }
      } else {
        skippedEnrichment += pdfUrl ? 1 : 0;
        enrichmentError = pdfUrl
          ? ocrAttempts >= Math.min(MAX_PDF_ENRICHMENTS_PER_RUN, limit)
            ? "Skipped PDF enrichment; per-run limit reached"
            : "Skipped PDF enrichment; run time budget reached"
          : "No official circular PDF found";
        errors.push({ url: pdfUrl ?? fallbackUrl, error: enrichmentError });
      }

      const previousEducation = asRecord(existingJob?.education_requirements);
      const previousExperience = asRecord(existingJob?.experience_requirements);
      const previousAge = asRecord(existingJob?.age_limit);
      const educationReq = skipOcr
        ? {
            required_degrees: stringArray(previousEducation.required_degrees),
            required_subjects: stringArray(previousEducation.required_subjects),
          }
        : {
            required_degrees: parsed?.required_degrees ?? [],
            required_subjects: parsed?.required_subjects ?? [],
          };
      const experienceReq = skipOcr
        ? {
            min_experience_years: numberOrNull(previousExperience.min_experience_years),
            preferred_skills: stringArray(previousExperience.preferred_skills),
          }
        : {
            min_experience_years: parsed?.min_experience_years ?? null,
            preferred_skills: parsed?.preferred_skills ?? [],
          };

      const { error } = await admin.from("jobs").upsert(
        {
          external_job_id: externalId,
          title: detail.job_title,
          organization: detail.job_utilities_govtorganization?.name ?? null,
          description:
            [
              detail.advertisement_no && `Advertisement: ${detail.advertisement_no}`,
              (parsed?.vacancy || detail.vacancy) &&
                `Vacancy: ${parsed?.vacancy || detail.vacancy}`,
              parsed?.quota_info && `Quota: ${parsed.quota_info}`,
              parsed?.application_fee && `Application fee: ${parsed.application_fee}`,
              parsed?.parse_notes && `Parse notes: ${parsed.parse_notes}`,
            ]
              .filter(Boolean)
              .join("\n") || null,
          deadline: toIsoDate(detail.deadline_date),
          salary: parsed?.salary_scale ?? existingJob?.salary ?? null,
          age_limit: {
            min_age:
              typeof detail.min_age === "number"
                ? detail.min_age
                : (parsed?.min_age ?? numberOrNull(previousAge.min_age)),
            max_age:
              typeof detail.max_age === "number"
                ? detail.max_age
                : (parsed?.max_age ?? numberOrNull(previousAge.max_age)),
          },
          education_requirements: educationReq,
          experience_requirements: experienceReq,
          circular_url: circularUrl,
          source_url: detail.application_site || detail.job_source || circularUrl,
          parsed_json: {
            api: {
              list: job,
              detail: {
                ...detail,
                advertisement_file: pdfUrl ?? detail.advertisement_file ?? null,
              },
              advertisement_file: pdfUrl ?? detail.advertisement_file ?? null,
            },
            llm: parsed ?? asRecord(existingJob?.parsed_json).llm ?? null,
            circular_pdf_url: pdfUrl,
            ocr_text_excerpt:
              parsed?.ocr_text_excerpt ??
              asRecord(existingJob?.parsed_json).ocr_text_excerpt ??
              null,
            requirements_status: status,
            enrichment_method:
              status === "unknown"
                ? enrichmentError
                  ? "failed"
                  : "none"
                : parsed?.extraction_provider === "landmark"
                  ? "mistral_ocr+landmark"
                  : parsed?.extraction_provider === "mistral"
                    ? "mistral_ocr"
                    : "firecrawl+rules",
            enrichment_error: enrichmentError,
            last_parse_attempt_at:
              attemptedOcr ||
              (!skipOcr && !!enrichmentError && !enrichmentError.includes("per-run"))
                ? new Date().toISOString()
                : (asRecord(existingJob?.parsed_json).last_parse_attempt_at ?? null),
            strategy_used: strategyUsed,
          },
        },
        { onConflict: "external_job_id" },
      );
      if (error) results.push({ url: circularUrl, ok: false, error: error.message });
      else results.push({ url: circularUrl, ok: true });
    } catch (e) {
      results.push({
        url: fallbackUrl,
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  const succeeded = results.filter((r) => r.ok).length;
  const failed = results.length - succeeded;
  const runErrors = [
    ...errors,
    ...results.filter((r) => !r.ok).map((r) => ({ url: r.url, error: r.error ?? "Unknown" })),
    {
      url: "strategy",
      error: JSON.stringify({
        enriched,
        ocr_attempts: ocrAttempts,
        skipped_enrichment: skippedEnrichment,
        strategy_used: strategyUsed,
      }),
    },
  ];
  await admin.from("crawl_runs").insert({
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    discovered: listed.length,
    attempted: todo.length,
    succeeded,
    failed,
    errors: runErrors,
  });

  console.log(
    `[crawl-jobs] strategy=${strategyUsed} discovered=${listed.length} attempted=${todo.length} succeeded=${succeeded} enriched=${enriched}`,
  );
  return {
    discovered: listed.length,
    attempted: todo.length,
    succeeded,
    failed,
    enriched,
    ocr_attempts: ocrAttempts,
    skipped_enrichment: skippedEnrichment,
    strategy_used: strategyUsed,
    results,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (!CRON_SECRET) {
    return new Response(
      JSON.stringify({ ok: false, error: "CRON_SECRET not configured on server" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
  if (req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    let limit = MAX_PER_RUN;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        if (typeof body?.limit === "number" && body.limit > 0 && body.limit <= 50) {
          limit = body.limit;
        }
      } catch {
        // Empty body is fine.
      }
    }
    const summary = await runCrawl(limit);
    return new Response(JSON.stringify({ ok: true, ...summary }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[crawl-jobs] failed", e);
    return new Response(
      JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});

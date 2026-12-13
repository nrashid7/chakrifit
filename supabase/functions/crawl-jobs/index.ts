// ChakriFit - daily government-jobs crawler.
//
// Uses the official Teletalk public API for discovery/details and the official
// Teletalk advertisement PDF for Mistral OCR requirement extraction.
//
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const API_BASE = "https://alljobs.teletalk.com.bd/api/v1";
const MEDIA_BASE = "https://alljobs.teletalk.com.bd/media";
const SITE_BASE = "https://alljobs.teletalk.com.bd";
const MAX_PER_RUN = 20;
const MAX_PDF_ENRICHMENTS_PER_RUN = 20;
const REQUEST_TIMEOUT_MS = 20_000;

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

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url: string, attempts = 3) {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "ChakriFit/1.0 (official-source job discovery)",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (response.ok) return response.json();
      lastError = new Error(`Teletalk request failed with HTTP ${response.status}`);
      if (response.status !== 429 && response.status < 500) break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
    if (attempt < attempts) await delay(400 * 2 ** (attempt - 1));
  }
  throw lastError ?? new Error("Teletalk request failed");
}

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

function safeHttpUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

async function fetchTeletalkJobList(page: number, limit: number) {
  const json = await fetchJsonWithRetry(`${API_BASE}/govt-jobs/list?page=${page}&limit=${limit}`);
  return { govtJobs: json.govtJobs ?? [], count: json.count ?? 0 };
}

async function fetchTeletalkJobDetail(id: string | number) {
  const json = await fetchJsonWithRetry(
    `${API_BASE}/govt-jobs/public-details?id=${encodeURIComponent(String(id))}`,
  );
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
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(`https://api.mistral.ai/v1/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${MISTRAL_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
      if (res.ok) return res.json();
      const responseText = await res.text();
      lastError = new Error(`Mistral ${path} ${res.status}: ${responseText.slice(0, 500)}`);
      if (res.status !== 429 && res.status < 500) break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
    if (attempt < 3) await delay(750 * 2 ** (attempt - 1));
  }
  console.error("[mistral] request failed", {
    path,
    pdfUrl: context.pdfUrl ?? null,
    jobId: context.jobId ?? null,
    jobTitle: context.jobTitle ?? null,
    error: lastError?.message ?? "Unknown Mistral error",
  });
  throw lastError ?? new Error("Mistral request failed");
}

function normalizeParsedPdf(value: unknown, ocrText: string) {
  const record = asRecord(value);
  return {
    required_degrees: stringArray(record.required_degrees),
    required_subjects: stringArray(record.required_subjects),
    min_experience_years: numberOrNull(record.min_experience_years),
    preferred_skills: stringArray(record.preferred_skills),
    salary_scale: stringOrNull(record.salary_scale),
    quota_info: stringOrNull(record.quota_info),
    district_restrictions: stringOrNull(record.district_restrictions),
    gender_restrictions: stringOrNull(record.gender_restrictions),
    min_age: numberOrNull(record.min_age),
    max_age: numberOrNull(record.max_age),
    age_cutoff_date: stringOrNull(record.age_cutoff_date),
    age_relaxation: stringOrNull(record.age_relaxation),
    minimum_gpa_or_class: stringOrNull(record.minimum_gpa_or_class),
    education_notes: stringOrNull(record.education_notes),
    experience_notes: stringOrNull(record.experience_notes),
    grade: stringOrNull(record.grade),
    application_start: stringOrNull(record.application_start),
    application_deadline: stringOrNull(record.application_deadline),
    application_url: stringOrNull(record.application_url),
    selection_process: stringOrNull(record.selection_process),
    documents_required: stringArray(record.documents_required),
    special_conditions: stringArray(record.special_conditions),
    vacancy: stringOrNull(record.vacancy),
    application_fee: stringOrNull(record.application_fee),
    matched_post_title: stringOrNull(record.matched_post_title),
    post_match_confidence: numberOrNull(record.post_match_confidence),
    requirements_status: stringOrNull(record.requirements_status),
    confidence_score: numberOrNull(record.confidence_score),
    parse_notes: stringOrNull(record.parse_notes),
    ocr_text_excerpt: ocrText.slice(0, 1000) || null,
  };
}

async function ocrPdfWithMistral(
  pdfUrl: string,
  context: Omit<MistralRequestContext, "pdfUrl"> = {},
) {
  const requestBody: MistralDocumentUrlRequest = {
    model: "mistral-ocr-latest",
    document: { type: "document_url", document_url: pdfUrl },
  };

  const requestContext = { ...context, pdfUrl };
  const ocrData = await postMistral("ocr", requestBody, requestContext);
  const fullText =
    ocrData?.pages
      ?.map((p: any) => p.markdown)
      .filter(Boolean)
      .join("\n\n") ?? "";
  if (fullText.length < 300) throw new Error("Mistral OCR returned too little text");
  return fullText;
}

async function extractRequirementsFromText(
  fullText: string,
  context: Omit<MistralRequestContext, "pdfUrl"> = {},
  pdfUrl?: string | null,
) {
  if (!MISTRAL_API_KEY) return null;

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
  "minimum_gpa_or_class": "string or null",
  "education_notes": "string or null",
  "min_experience_years": null,
  "experience_notes": "string or null",
  "preferred_skills": [],
  "salary_scale": "grade and pay range as string e.g. Grade-13, 11000-26590 BDT",
  "grade": "string or null",
  "quota_info": "string or null",
  "district_restrictions": "string or null",
  "gender_restrictions": "string or null",
  "min_age": null,
  "max_age": null,
  "age_cutoff_date": "string or null",
  "age_relaxation": "string or null",
  "vacancy": "vacancy count as string or null",
  "application_fee": "application fee as string or null",
  "application_start": "string or null YYYY-MM-DD",
  "application_deadline": "string or null YYYY-MM-DD",
  "application_url": "string or null",
  "selection_process": "string or null",
  "documents_required": [],
  "special_conditions": [],
  "confidence_score": 0.0,
  "requirements_status": "parsed",
  "parse_notes": "short note if fields are unclear"
}
Rules:
- required_degrees must contain only degree level names.
- required_subjects must contain only discipline/major names.
- Handle both Bangla and English.
- If a field is not mentioned, use null or empty array.
- Do not guess.
- Do not include markdown.
- Do not include explanation outside the JSON object.

Circular text:
${fullText.slice(0, 16000)}`;

  const chatData = await postMistral(
    "chat/completions",
    {
      model: "mistral-small-latest",
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }],
    },
    { ...context, pdfUrl },
  );
  const content = chatData?.choices?.[0]?.message?.content ?? "";
  const parsed = extractJsonObject(content);
  return parsed ? normalizeParsedPdf(parsed, fullText) : null;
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
  if (hasKeyRequirements) return "parsed";
  return parsed.salary_scale || parsed.quota_info || parsed.vacancy || parsed.application_fee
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

async function getCachedDocumentText(documentUrl: string) {
  const { data, error } = await admin
    .from("source_documents")
    .select("extracted_text")
    .eq("source", "teletalk")
    .eq("document_url", documentUrl)
    .eq("extraction_status", "extracted")
    .maybeSingle();
  if (error) {
    console.warn("[crawl-jobs] source document cache unavailable", error.message);
    return null;
  }
  return stringOrNull(data?.extracted_text);
}

async function cacheDocumentText(
  documentUrl: string,
  extractedText: string,
  sourceUrl?: string | null,
) {
  const { error } = await admin.from("source_documents").upsert(
    {
      source: "teletalk",
      source_url: sourceUrl ?? null,
      document_url: documentUrl,
      extracted_text: extractedText,
      extraction_method: "mistral_ocr",
      extraction_status: "extracted",
      last_error: null,
      metadata: { characters: extractedText.length },
    },
    { onConflict: "source,document_url" },
  );
  if (error) console.warn("[crawl-jobs] failed to cache OCR text", error.message);
}

async function runCrawl(limit: number) {
  const startedAt = new Date().toISOString();
  const errors: Array<{ url: string; error: string }> = [];
  const pageSize = Math.min(20, Math.max(5, limit));
  let listed: any[] = [];
  let ocrAttempts = 0;
  let llmExtractionAttempts = 0;
  let cachedDocuments = 0;
  let enriched = 0;
  let skippedEnrichment = 0;
  const documentTextCache = new Map<string, string>();

  try {
    let page = 1;
    while (listed.length < limit * 2 && page <= 5) {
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

  const todo = listed.slice(0, limit);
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
      const existingParsedJson = asRecord(existingJob?.parsed_json);
      const existingLlm = asRecord(existingParsedJson.llm);
      const sameDocument = !!pdfUrl && existingParsedJson.circular_pdf_url === pdfUrl;
      const skipOcr = shouldSkipOcr(existingJob, pdfUrl);
      let parsed = null;
      let enrichmentError = null;
      let status: "parsed" | "partial" | "unknown" = skipOcr ? "parsed" : "unknown";

      if (skipOcr) {
        skippedEnrichment += 1;
      } else if (pdfUrl && !MISTRAL_API_KEY) {
        skippedEnrichment += 1;
        enrichmentError = "MISTRAL_API_KEY is not configured";
        errors.push({ url: pdfUrl, error: enrichmentError });
      } else if (pdfUrl) {
        try {
          let documentText = documentTextCache.get(pdfUrl) ?? (await getCachedDocumentText(pdfUrl));
          if (documentText) {
            documentTextCache.set(pdfUrl, documentText);
            cachedDocuments += 1;
          }
          if (!documentText && ocrAttempts < MAX_PDF_ENRICHMENTS_PER_RUN) {
            await delay(1000);
            ocrAttempts += 1;
            documentText = await ocrPdfWithMistral(pdfUrl, {
              jobId: detail.id,
              jobTitle: detail.job_title,
            });
            documentTextCache.set(pdfUrl, documentText);
            await cacheDocumentText(
              pdfUrl,
              documentText,
              detail.job_source ?? detail.application_site ?? null,
            );
          }

          if (!documentText) {
            skippedEnrichment += 1;
            enrichmentError = "OCR budget reached before this circular document was read";
            errors.push({ url: pdfUrl, error: enrichmentError });
          } else if (llmExtractionAttempts < MAX_PDF_ENRICHMENTS_PER_RUN) {
            llmExtractionAttempts += 1;
            parsed = await extractRequirementsFromText(
              documentText,
              {
                jobId: detail.id,
                jobTitle: detail.job_title,
                organization: detail.job_utilities_govtorganization?.name ?? null,
                advertisementNo: detail.advertisement_no ?? null,
                vacancy: detail.vacancy ?? null,
                deadline: detail.deadline_date ?? null,
              },
              pdfUrl,
            );
            status = requirementsStatus(parsed);
            if (parsed && status !== "unknown") enriched += 1;
          } else {
            skippedEnrichment += 1;
            enrichmentError = "Skipped extraction because the per-run model budget was reached";
            errors.push({ url: pdfUrl, error: enrichmentError });
          }
        } catch (e) {
          enrichmentError = e instanceof Error ? e.message : String(e);
          errors.push({ url: pdfUrl, error: enrichmentError });
        }
      } else {
        enrichmentError = "No official circular PDF found";
        errors.push({ url: pdfUrl ?? fallbackUrl, error: enrichmentError });
      }
      if (!parsed && sameDocument) {
        const previousStatus = stringOrNull(existingParsedJson.requirements_status);
        if (
          previousStatus === "parsed" ||
          previousStatus === "partial" ||
          previousStatus === "unknown"
        ) {
          status = previousStatus;
        }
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
            required_degrees:
              parsed?.required_degrees ??
              (sameDocument ? stringArray(previousEducation.required_degrees) : []),
            required_subjects:
              parsed?.required_subjects ??
              (sameDocument ? stringArray(previousEducation.required_subjects) : []),
          };
      const experienceReq = skipOcr
        ? {
            min_experience_years: numberOrNull(previousExperience.min_experience_years),
            preferred_skills: stringArray(previousExperience.preferred_skills),
          }
        : {
            min_experience_years:
              parsed?.min_experience_years ??
              (sameDocument ? numberOrNull(previousExperience.min_experience_years) : null),
            preferred_skills:
              parsed?.preferred_skills ??
              (sameDocument ? stringArray(previousExperience.preferred_skills) : []),
          };
      const org = detail.job_utilities_govtorganization;
      const applicationUrl =
        safeHttpUrl(detail.application_site) ?? safeHttpUrl(detail.job_source) ?? fallbackUrl;

      const { error } = await admin.from("jobs").upsert(
        {
          external_job_id: externalId,
          title: detail.job_title,
          title_bn: detail.job_title_bn ?? null,
          organization: org?.name ?? null,
          organization_id: String(detail.organization_id),
          organization_name_bn: org?.name_bn ?? null,
          source: "teletalk",
          source_published_date: toIsoDate(
            detail.advertisement_published_date ?? detail.published_date,
          ),
          source_status: detail.status == null ? null : String(detail.status),
          source_document_url: pdfUrl,
          application_url: applicationUrl,
          is_active: true,
          last_checked_at: new Date().toISOString(),
          data_quality: {
            requirements_status: status,
            extraction_method:
              status === "unknown" ? (enrichmentError ? "failed" : "none") : "mistral_ocr",
            post_match_confidence: parsed?.post_match_confidence ?? null,
            confidence_score: parsed?.confidence_score ?? null,
            last_successful_extraction_at: status === "unknown" ? null : new Date().toISOString(),
          },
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
          source_url: applicationUrl,
          parsed_json: {
            api: {
              list: job,
              detail: {
                ...detail,
                advertisement_file: pdfUrl ?? detail.advertisement_file ?? null,
              },
              advertisement_file: pdfUrl ?? detail.advertisement_file ?? null,
            },
            llm: parsed ?? (sameDocument ? existingLlm : null),
            circular_pdf_url: pdfUrl,
            ocr_text_excerpt:
              parsed?.ocr_text_excerpt ??
              (sameDocument ? existingParsedJson.ocr_text_excerpt : null) ??
              null,
            requirements_status: status,
            enrichment_method:
              status === "unknown" ? (enrichmentError ? "failed" : "none") : "mistral_ocr",
            enrichment_error: enrichmentError,
            strategy_used: "teletalk_api_mistral_ocr",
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
        llm_extraction_attempts: llmExtractionAttempts,
        cached_documents: cachedDocuments,
        skipped_enrichment: skippedEnrichment,
        strategy_used: "teletalk_api_mistral_ocr",
      }),
    },
  ];
  await admin.from("crawl_runs").insert({
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    status: failed > 0 && succeeded === 0 ? "failed" : "completed",
    discovered: listed.length,
    attempted: todo.length,
    succeeded,
    failed,
    errors: runErrors,
  });

  console.log(
    `[crawl-jobs] strategy=teletalk_api_mistral_ocr discovered=${listed.length} attempted=${todo.length} succeeded=${succeeded} enriched=${enriched}`,
  );
  return {
    discovered: listed.length,
    attempted: todo.length,
    succeeded,
    failed,
    enriched,
    ocr_attempts: ocrAttempts,
    llm_extraction_attempts: llmExtractionAttempts,
    cached_documents: cachedDocuments,
    skipped_enrichment: skippedEnrichment,
    strategy_used: "teletalk_api_mistral_ocr",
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

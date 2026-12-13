import { z } from "zod";

export const TELETALK_API_BASE = "https://alljobs.teletalk.com.bd/api/v1";
export const TELETALK_SITE_BASE = "https://alljobs.teletalk.com.bd";
const TELETALK_MEDIA_BASE = `${TELETALK_SITE_BASE}/media`;
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;

const OrganizationSchema = z
  .object({
    id: z.number().int(),
    name: z.string().min(1),
    name_bn: z.string().nullable().optional(),
    short_name: z.string().nullable().optional(),
    website: z.string().nullable().optional(),
  })
  .passthrough();

export const TeletalkListJobSchema = z
  .object({
    id: z.number().int().positive(),
    job_title: z.string().min(1),
    job_title_bn: z.string().nullable().optional(),
    job_id: z.string().min(1),
    application_site: z.string().nullable().optional(),
    vacancy: z.string().nullable().optional(),
    vacancy_not_specific: z.boolean().optional(),
    published_date: z.string().nullable().optional(),
    deadline_date: z.string().nullable().optional(),
    organization_id: z.number().int(),
    created_at: z.string().nullable().optional(),
    job_utilities_govtorganization: OrganizationSchema.optional(),
  })
  .passthrough();

export const TeletalkDetailSchema = TeletalkListJobSchema.extend({
  organization_id: z.number().int().optional(),
  min_age: z.number().nullable().optional(),
  max_age: z.number().nullable().optional(),
  advertisement_file: z.string().nullable().optional(),
  advertisement_no: z.string().nullable().optional(),
  advertisement_published_date: z.string().nullable().optional(),
  job_source: z.string().nullable().optional(),
  status: z.number().nullable().optional(),
});

export type TeletalkOrg = z.infer<typeof OrganizationSchema>;
export type TeletalkListJob = z.infer<typeof TeletalkListJobSchema>;
export type TeletalkDetail = z.infer<typeof TeletalkDetailSchema>;

type FetchOptions = {
  attempts?: number;
  timeoutMs?: number;
};

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url: string, options: FetchOptions = {}): Promise<Response> {
  const attempts = options.attempts ?? MAX_ATTEMPTS;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "ChakriFit/1.0 (official-source job discovery)",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return response;
      if (response.status !== 429 && response.status < 500) {
        throw new Error(`Teletalk request failed with HTTP ${response.status}`);
      }
      lastError = new Error(`Teletalk request failed with HTTP ${response.status}`);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }

    if (attempt < attempts) {
      await sleep(400 * 2 ** (attempt - 1));
    }
  }

  throw lastError ?? new Error("Teletalk request failed");
}

export async function fetchTeletalkJobList(
  page: number,
  limit: number,
): Promise<{ govtJobs: TeletalkListJob[]; count: number }> {
  const url = `${TELETALK_API_BASE}/govt-jobs/list?page=${page}&limit=${limit}`;
  const response = await fetchWithRetry(url);
  const json = (await response.json()) as { govtJobs?: unknown; count?: unknown };
  const parsed = z.array(TeletalkListJobSchema).safeParse(json.govtJobs ?? []);
  if (!parsed.success) {
    throw new Error(`Unexpected Teletalk list shape: ${parsed.error.message}`);
  }
  return {
    govtJobs: parsed.data,
    count: typeof json.count === "number" ? json.count : 0,
  };
}

export async function fetchTeletalkJobDetail(id: string | number): Promise<TeletalkDetail | null> {
  const url = `${TELETALK_API_BASE}/govt-jobs/public-details?id=${encodeURIComponent(String(id))}`;
  const response = await fetchWithRetry(url);
  const json = (await response.json()) as { details?: unknown };
  if (!json.details) return null;
  const parsed = TeletalkDetailSchema.safeParse(json.details);
  if (!parsed.success) {
    throw new Error(`Unexpected Teletalk detail shape: ${parsed.error.message}`);
  }
  return parsed.data;
}

export function resolveTeletalkMediaUrl(value?: string | null): string | null {
  return resolveTeletalkDocumentUrl(value);
}

export function resolveTeletalkDocumentUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return resolveTeletalkMediaUrl(trimmed);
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

  return trimmed.startsWith("media/")
    ? `${TELETALK_SITE_BASE}/${encodedPath}`
    : `${TELETALK_MEDIA_BASE}/${encodedPath}`;
}

export function safeHttpUrl(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function teletalkApplicationFallback(
  job: Pick<TeletalkListJob, "organization_id" | "job_id">,
): string {
  return `${TELETALK_SITE_BASE}/jobs/government/${job.organization_id}?jobId=${encodeURIComponent(job.job_id)}`;
}
